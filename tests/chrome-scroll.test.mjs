import { writePages } from "./fixtures/pages.ts";
import { testExtension } from "../scripts/test-extension.mjs";
import {
  chromePipe,
  pause,
  evaluate,
  loadFreshExtension,
} from "../scripts/chrome-pipe.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const base = path.resolve(import.meta.dirname, ".."),
  results = [];
let c, relay, test;
const pass = (name) => {
  results.push({ name, passed: true });
  console.log("PASS", name);
};
try {
  c = await chromePipe();
  test = await testExtension(base);
  const pages = await writePages(path.join(test.workdir, "pages"), test.folder);
  const { id } = await loadFreshExtension(c, test.folder);
  await pause(400);
  const errors = [];
  c.on((e) => {
    if (e.method === "Runtime.exceptionThrown")
      errors.push(
        e.params.exceptionDetails.exception?.description ||
          e.params.exceptionDetails.text,
      );
  });
  const worker = (await c.call("Target.getTargets")).targetInfos.find(
    (t) => t.url === `chrome-extension://${id}/background.js`,
  );
  if (worker) {
    const { sessionId: w } = await c.call("Target.attachToTarget", {
      targetId: worker.targetId,
      flatten: true,
    });
    await c.call("Runtime.enable", {}, w);
    await c.call("Network.enable", {}, w);
    c.on((e) => {
      if (e.sessionId === w && e.method === "Network.loadingFailed")
        console.log("TEST NETWORK", e.params.errorText);
    });
  }
  const tmp = test.stub;
  relay = spawn(
    "/usr/bin/python3",
    [path.join(base, "tests/stub_runner.py"), tmp, id],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        PYTHONDONTWRITEBYTECODE: "1",
        SLOP_TEST_PORT: String(test.port),
      },
    },
  );
  await new Promise((resolve, reject) => {
    relay.stdout.once("data", resolve);
    relay.stdout.on("data", (d) => {
      if (process.env.SLOP_TEST_DEBUG) process.stdout.write(d);
    });
    relay.once("exit", (n) => reject(Error("Stub exit " + n)));
    relay.stderr.on("data", (d) => process.stderr.write(d));
  });
  const { targetId } = await c.call("Target.createTarget", {
      url: "about:blank",
    }),
    { sessionId: s } = await c.call("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
  let html = fs.readFileSync(pages.article, "utf8");
  c.on((e) => {
    if (e.sessionId === s && e.method === "Fetch.requestPaused")
      c.call(
        "Fetch.fulfillRequest",
        {
          requestId: e.params.requestId,
          responseCode: 200,
          responseHeaders: [
            { name: "Content-Type", value: "text/html; charset=utf-8" },
          ],
          body: Buffer.from(html).toString("base64"),
        },
        s,
      ).catch(() => {});
  });
  await c.call(
    "Fetch.enable",
    { patterns: [{ urlPattern: "http*://*/*" }] },
    s,
  );
  await c.call(
    "Emulation.setDeviceMetricsOverride",
    { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false },
    s,
  );
  const ev = (x) => evaluate(c, s, x),
    panel = () =>
      ev(
        `(()=>{const el=document.getElementById('slop-lens-panel'),sh=el?.shadowRoot;return sh?{title:sh.querySelector('.title').textContent,checked:Number(el.dataset.checked),words:Number(el.dataset.words),reused:Number(el.dataset.reused),short:Number(el.dataset.short),detail:el.dataset.failure,source:el.dataset.source,height:el.getBoundingClientRect().height,infoHidden:sh.querySelector('.info').hidden}:null})()`,
      );
  const nav = async (url) => {
    await c.call("Page.navigate", { url }, s);
    await pause(250);
    await c.call("Target.activateTarget", { targetId });
  };
  await nav("https://example.org/article");
  const { targetInfos } = await c.call("Target.getTargets", {
      filter: [{ type: "tab", exclude: false }],
    }),
    tabId = targetInfos.find((t) => t.url.includes("example.org")).targetId;
  const action = async () => {
    await c.call("Extensions.triggerAction", { id, targetId: tabId });
    await pause(200);
  };
  const wait = async (fn) => {
    for (let i = 0; i < 300; i++) {
      if (await fn()) return;
      await pause(100);
    }
    throw Error(
      "Wait timed out: " + String(fn) + " " + JSON.stringify(await panel()),
    );
  };
  const count = () => {
    try {
      return JSON.parse(fs.readFileSync(path.join(tmp, "budget.json")))
        .totalRequests;
    } catch {
      return 0;
    }
  };
  await ev(
    `window.original=document.querySelector('article').innerHTML;window.originalLink=document.getElementById('fixture-link');let range=document.createRange();range.selectNodeContents(originalLink);CSS.highlights.set('another-tool',new Highlight(range));`,
  );
  await action();
  await wait(async () => !(await panel())?.title.startsWith("Scanning"));
  let p = await panel();
  assert.equal(p.title, "1 signal");
  assert.equal(p.source, "Simulated · relay stub");
  assert.ok(p.height < 60);
  assert.equal(p.infoHidden, true);
  pass(
    "real toolbar starts scanning with a compact chip; details hidden by default",
  );
  const sh = "document.getElementById('slop-lens-panel').shadowRoot",
    click = (selector) =>
      ev(`${sh}.querySelector(${JSON.stringify(selector)}).click()`);
  await click(".toggle");
  await click(".row");
  assert.equal(
    await ev(`${sh}.querySelector('.classification').textContent`),
    "AI-generated",
  );
  assert.deepEqual(
    await ev(`[...${sh}.querySelectorAll('.value')].map(n=>n.textContent)`),
    ["1%", "2%", "97%"],
  );
  assert.equal(
    await ev(`${sh}.querySelector('.quote').textContent`),
    await ev(`[...CSS.highlights.get('slop-lens-strong')][0].toString()`),
  );
  assert.equal(await ev(`CSS.highlights.has('slop-lens-selected')`), true);
  pass(
    "real toolbar details show the exact passage and all three returned model scores",
  );
  await click(".jump");
  await pause(350);
  assert.equal(await ev(`CSS.highlights.get('slop-lens-selected').size`), 1);
  await c.call(
    "Emulation.setDeviceMetricsOverride",
    { width: 390, height: 680, deviceScaleFactor: 1, mobile: false },
    s,
  );
  assert.equal(
    await ev(
      `(()=>{const r=document.getElementById('slop-lens-panel').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0})()`,
    ),
    true,
  );
  await c.call(
    "Emulation.setDeviceMetricsOverride",
    { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false },
    s,
  );
  pass("passage navigation and the detail panel fit a narrow viewport");

  await action();
  assert.equal(await panel(), null);
  assert.deepEqual(
    await ev(
      `({same:originalLink===document.getElementById('fixture-link'),unchanged:original===document.querySelector('article').innerHTML,other:CSS.highlights.has('another-tool'),own:CSS.highlights.has('slop-lens-strong')||CSS.highlights.has('slop-lens-selected')})`,
    ),
    { same: true, unchanged: true, other: true, own: false },
  );
  pass(
    "off clears only Slop Lens; original text, link and other highlights survive",
  );
  await action();
  await wait(async () => !(await panel()).title.startsWith("Scanning"));
  assert.equal(count(), 1);
  assert.equal((await panel()).reused, 1);
  pass("turning back on reuses unchanged results");
  await action();
  const prose =
    "This synthetic post describes a community garden and the choices its volunteers made during a rainy weekend while sharing tools and comparing the seedlings they had raised at home. ".repeat(
      3,
    );
  html = `<meta charset="utf-8"><style>body{font:18px/1.6 Georgia;margin:30px}article{max-width:800px;padding:20px}</style><main role="feed"><article id="first" data-testid="tweet"><div data-testid="tweetText">Before 🦊 <a id="linked" href="#linked"><em>linked words</em></a>. ${prose}</div></article><div style="height:1400px"></div><article id="second" data-testid="tweet"><div data-testid="tweetText">Newly visible second post. ${prose}</div></article><div style="height:1200px"></div></main>`;
  await nav("https://x.com/home");
  await ev(
    `window.feedLink=document.getElementById('linked');window.feedClicks=0;window.cardHTML=document.getElementById('first').innerHTML;feedLink.addEventListener('click',e=>{e.preventDefault();feedClicks++})`,
  );
  await action();
  await wait(
    async () => count() === 2 && !(await panel()).title.startsWith("Scanning"),
  );
  assert.equal(await ev(`CSS.highlights.get('slop-lens-strong').size`), 1);
  assert.equal(
    await ev(
      `[...CSS.highlights.get('slop-lens-strong')][0].toString().includes('🦊 linked words')`,
    ),
    true,
  );
  pass("only visible feed text is scanned; emoji/link/italic range verified");
  await c.call("ServiceWorker.enable", {}, s);
  await c.call("ServiceWorker.stopAllWorkers", {}, s);
  await pause(150);
  await ev(`document.getElementById('second').scrollIntoView()`);
  await wait(
    async () => count() === 3 && !(await panel()).title.startsWith("Scanning"),
  );
  assert.equal((await panel()).checked, 2);
  pass(
    "scroll scans newly visible posts even after the extension service worker restarts",
  );
  await ev("scrollTo(0,0)");
  await pause(900);
  assert.equal(count(), 3);
  pass("scrolling back reuses checked posts without spending again");
  await ev(
    `document.getElementById('first').insertAdjacentHTML('afterend','<article data-feed-post><p>Inserted visible post. ${prose}</p></article>')`,
  );
  await wait(
    async () => count() === 4 && !(await panel()).title.startsWith("Scanning"),
  );
  pass("newly inserted visible feed posts are picked up automatically");
  await action();
  await ev(
    `document.getElementById('first').insertAdjacentHTML('afterend','<article data-feed-post><p>After off must not scan. ${prose}</p></article>')`,
  );
  await pause(900);
  assert.equal(count(), 4);
  assert.equal(await panel(), null);
  pass("off stops observers and prevents further automatic submissions");
  await ev("feedLink.click()");
  assert.deepEqual(
    await ev(
      `({same:feedLink===document.getElementById('linked'),clicks:feedClicks,unchanged:cardHTML===document.getElementById('first').innerHTML,italic:feedLink.querySelector('em').textContent})`,
    ),
    { same: true, clicks: 1, unchanged: true, italic: "linked words" },
  );
  pass(
    "clearing the emoji/link highlight preserves inline nodes, markup and link handlers",
  );
  html = `<meta charset="utf-8"><div role="main"><h1>SUBJECT SECRET</h1><div>RECIPIENT SECRET</div><div class="a3s aiL"><p>Opened synthetic email. ${prose}</p><div class="gmail_quote">QUOTED SECRET ${prose}</div></div><div role="textbox" contenteditable="true">DRAFT SECRET ${prose}</div><input type="password" value="PASSWORD SECRET"><div class="attachments">ATTACHMENT SECRET</div></div>`;
  await nav("https://mail.google.com/mail/u/0/#inbox/synthetic");
  await action();
  await wait(
    async () => count() === 5 && !(await panel()).title.startsWith("Scanning"),
  );
  assert.equal((await panel()).title, "1 signal");
  const texts = JSON.parse(
    fs.readFileSync(path.join(tmp, "synthetic-text-audit.json"), "utf8"),
  );
  const email = texts.at(-1);
  assert.match(email, /Opened synthetic email/);
  assert.doesNotMatch(email, /SECRET/);
  pass(
    "Gmail expanded message body scans; subject, recipients, draft, password, attachments and quoted text excluded",
  );
  await ev(
    `location.hash='#inbox/another';document.querySelector('.a3s').innerHTML='<p>Next opened synthetic email. ${prose}</p>'`,
  );
  await wait(
    async () => count() === 6 && !(await panel()).title.startsWith("Scanning"),
  );
  pass("opening another email while enabled checks its body automatically");
  html = "<main><p>Local synthetic reading page. " + prose + "</p></main>";
  await nav("http://localhost:3001/synthetic-test");
  await action();
  await wait(
    async () => count() === 7 && !(await panel()).title.startsWith("Scanning"),
  );
  assert.equal((await panel()).title, "1 signal");
  pass("owner-authorized localhost reading pages are supported");
  await action();
  const long = Array.from(
    { length: 25 },
    (_, i) => `<p>Paragraph ${i}. ${prose}</p>`,
  ).join("");
  html =
    "<style>body{font:20px/2 Georgia;max-width:700px;margin:30px}p{margin-bottom:50px}</style><article>" +
    long +
    "</article>";
  await nav("https://example.org/long-article");
  await action();
  await wait(
    async () => count() === 8 && !(await panel()).title.startsWith("Scanning"),
  );
  await ev("scrollTo(0,document.body.scrollHeight)");
  await wait(
    async () => count() === 9 && !(await panel()).title.startsWith("Scanning"),
  );
  pass(
    "scrolling a long article checks later chunks beyond the first 1,000 words",
  );
  await action();
  html = "<main><article><p>Too short.</p></article></main>";
  await nav("https://example.org/short");
  await action();
  await wait(async () => !(await panel()).title.startsWith("Scanning"));
  assert.equal((await panel()).title, "On · waiting for text");
  assert.equal(count(), 9);
  pass("short content waits quietly instead of declaring the page ineligible");
  await ev(
    `document.querySelector('article p').append(' ${"A synthetic continuation about gardens and tools. ".repeat(10)}')`,
  );
  await wait(
    async () => count() === 10 && !(await panel()).title.startsWith("Scanning"),
  );
  pass("waiting short pages start checking when enough reading text appears");

  await action();
  const beforeEdges = count();
  html =
    '<style>body{font:18px/1.6 Georgia;margin:30px}</style><main role="feed"><article data-feed-post id="recycled"><p>Original recycled item. ' +
    prose +
    "</p></article><article data-feed-post><p>Short independent post.</p></article></main>";
  await nav("https://example.org/recycled-feed");
  await action();
  await wait(
    async () =>
      count() === beforeEdges + 1 &&
      !(await panel()).title.startsWith("Scanning"),
  );
  await click(".toggle");
  assert.match(
    await ev(`${sh}.querySelector('.detail').textContent`),
    /under 50 words.*unchecked/,
  );
  assert.equal(await ev(`${sh}.querySelectorAll('.row').length`), 1);
  await click(".row");
  await ev(
    `document.querySelector('#recycled p').textContent=${JSON.stringify("A different recycled post. " + prose)}`,
  );
  await pause(100);
  assert.equal(await ev(`${sh}.querySelector('.quote')?.textContent||''`), "");
  assert.equal(await ev(`CSS.highlights.has('slop-lens-selected')`), false);
  await wait(
    async () =>
      count() === beforeEdges + 2 &&
      !(await panel()).title.startsWith("Scanning"),
  );
  assert.match(
    await ev(`[...CSS.highlights.get('slop-lens-strong')][0].toString()`),
    /^A different recycled post/,
  );
  pass(
    "recycled feed items discard stale details and ranges; short posts remain visibly unchecked",
  );
  const { targetId: cover } = await c.call("Target.createTarget", {
    url: "about:blank",
  });
  await c.call("Target.activateTarget", { targetId: cover });
  await wait(async () => (await ev("document.visibilityState")) === "hidden");
  await ev(
    `document.querySelector('#recycled p').textContent=${JSON.stringify("Text changed while hidden. " + prose)}`,
  );
  await pause(1100);
  assert.equal(count(), beforeEdges + 2);
  await c.call("Target.activateTarget", { targetId });
  await wait(
    async () =>
      count() === beforeEdges + 3 &&
      !(await panel()).title.startsWith("Scanning"),
  );
  await c.call("Target.closeTarget", { targetId: cover });
  pass(
    "a genuinely hidden tab pauses new submissions and resumes when visible",
  );
  await action();
  html =
    '<main role="feed"><article data-feed-post><p>Delayed synthetic reply. ' +
    prose +
    "</p></article><article data-feed-post><p>Must never be queued after off. " +
    prose +
    "</p></article></main>";
  await nav("https://example.org/delayed");
  await action();
  await wait(async () =>
    fs.existsSync(path.join(tmp, "delayed-request-started")),
  );
  await action();
  await pause(2200);
  assert.equal(await panel(), null);
  assert.equal(
    await ev(
      `CSS.highlights.has('slop-lens-strong')||CSS.highlights.has('slop-lens-selected')`,
    ),
    false,
  );
  assert.equal(count(), beforeEdges + 4);
  pass(
    "late replies after OFF cannot restore highlights or submit the next queued post",
  );
  await c.call("Fetch.disable", {}, s);
  await nav("file://" + pages.demo);
  await c.call(
    "Network.emulateNetworkConditions",
    { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 },
    s,
  );
  await ev('document.getElementById("toggle").click()');
  await wait(async () => (await panel())?.title === "2 signals");
  assert.equal((await panel()).source, "Simulated · offline");
  assert.ok((await panel()).height < 60);
  await click(".toggle");
  assert.equal(await ev(`${sh}.querySelectorAll('.row').length`), 2);
  await ev(`${sh}.querySelector('.tabs button:last-child').click()`);
  assert.deepEqual(
    await ev(
      `[...${sh}.querySelectorAll('.rowtop')].map(n=>n.children[1].textContent)`,
    ),
    [
      "Human-written",
      "AI-generated",
      "Human-written",
      "AI-assisted",
      "AI-generated",
      "Human-written",
    ],
  );
  await ev(`${sh}.querySelectorAll('.row')[3].click()`);
  assert.deepEqual(
    await ev(`[...${sh}.querySelectorAll('.value')].map(n=>n.textContent)`),
    ["12%", "76%", "12%"],
  );
  assert.equal(
    await ev(`${sh}.querySelector('.classification').textContent`),
    "AI-assisted",
  );
  assert.equal(await ev(`${sh}.activeElement.className`), "back");
  pass(
    "offline mixed article exposes human, assisted and generated classifications with exact fixture scores",
  );
  const detailShot = await c.call(
    "Page.captureScreenshot",
    { format: "png" },
    s,
  );
  fs.writeFileSync(
    path.join(test.artifacts, "passage-details.png"),
    Buffer.from(detailShot.data, "base64"),
  );
  await c.call(
    "Input.dispatchKeyEvent",
    {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    },
    s,
  );
  assert.equal((await panel()).infoHidden, true);
  assert.equal(await ev(`${sh}.activeElement.className`), "toggle");
  await click(".toggle");
  await ev(`${sh}.querySelector('.tabs button:last-child').focus()`);
  await c.call(
    "Input.dispatchKeyEvent",
    {
      type: "keyDown",
      key: "ArrowLeft",
      code: "ArrowLeft",
      windowsVirtualKeyCode: 37,
    },
    s,
  );
  assert.equal(
    await ev(
      `${sh}.querySelector('.tabs button[aria-selected=true]').textContent`,
    ),
    "Signals",
  );
  pass(
    "details support focus, keyboard tabs, and Escape without turning scanning off",
  );
  const listShot = await c.call("Page.captureScreenshot", { format: "png" }, s);
  fs.writeFileSync(
    path.join(test.artifacts, "checked-passages.png"),
    Buffer.from(listShot.data, "base64"),
  );
  await click(".toggle");
  await ev(
    `document.querySelectorAll('#prose p')[1].scrollIntoView({block:'center',behavior:'instant'})`,
  );
  await pause(300);
  const point = await ev(
    `(()=>{const p=document.querySelectorAll('#prose p')[1],r=document.createRange();r.setStart(p.firstChild,0);r.setEnd(p.firstChild,6);const b=r.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})()`,
  );
  await c.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...point }, s);
  await pause(240);
  assert.equal(await ev(`${sh}.querySelector('.tip').hidden`), false);
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mousePressed", button: "left", clickCount: 1, ...point },
    s,
  );
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mouseReleased", button: "left", clickCount: 1, ...point },
    s,
  );
  assert.equal(
    await ev(`${sh}.querySelector('.classification').textContent`),
    "AI-generated",
  );
  pass("hovering and clicking highlighted prose opens its passage details");
  await ev('document.getElementById("toggle").click()');
  assert.equal(await panel(), null);
  pass(
    "self-contained demo works fully offline with the compact simulated chip",
  );
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(test.artifacts, "chrome-scroll-results.json"),
    JSON.stringify(
      {
        passed: true,
        entryPoint: "Extensions.triggerAction",
        syntheticOnly: true,
        headless: true,
        results,
      },
      null,
      2,
    ),
  );
  console.log(results.length + " continuous toolbar checks passed");
} finally {
  if (c) await c.close();
  relay?.kill();
  test?.remove();
}
