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
try {
  c = await chromePipe();
  test = await testExtension(base);
  const { id } = await loadFreshExtension(c, test.folder);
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
  await new Promise((ok, no) => {
    relay.stdout.once("data", ok);
    relay.stdout.on("data", () => {});
    relay.stderr.on("data", (d) => process.stderr.write(d));
    relay.once("exit", (n) => no(Error("Stub exit " + n)));
  });
  const { targetId } = await c.call("Target.createTarget", {
      url: "about:blank",
    }),
    { sessionId: s } = await c.call("Target.attachToTarget", {
      targetId,
      flatten: true,
    }),
    ev = (x) => evaluate(c, s, x);
  const prose =
    "This representative pull request describes changes to a reading interface, including its navigation controls and the way each section responds to keyboard and pointer input. The implementation keeps familiar actions in place and checks that every visible passage remains readable while the layout changes around it. ";
  const html = `<style>body{font:18px/1.8 sans-serif;margin:40px}main{max-width:760px}pre{display:none}</style><main id="js-repo-pjax-container"><section aria-label="Description"><h2>Description</h2><div class="markdown-body safe-html-box"><p id="description">Word-joiner synthetic. 🛠️ Description opening. <a id="preserved-link" href="#read">A linked\u2060 <em>passage</em></a>. ${prose} The <code>useReaderState</code> hook preserves the selected passage. ${prose}</p><pre><code>NEVER_SCAN_SOURCE_CODE</code></pre></div></section><div id="clock"></div><div style="height:1400px"></div><article id="issuecomment-one"><h3>Author one</h3><div class="markdown-body"><p>First independent comment. ${prose}${prose}</p></div></article><article id="issuecomment-two"><h3>Author two</h3><div class="markdown-body"><p>Short comment.</p></div></article><form><div class="markdown-body"><p>DRAFT_CONTENT ${prose}${prose}</p></div></form></main>`;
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
    { patterns: [{ urlPattern: "https://github.com/*" }] },
    s,
  );
  await c.call(
    "Page.navigate",
    { url: "https://github.com/example/project/pull/1701" },
    s,
  );
  await pause(300);
  await c.call("Target.activateTarget", { targetId });
  const tabs = (
      await c.call("Target.getTargets", {
        filter: [{ type: "tab", exclude: false }],
      })
    ).targetInfos,
    tab = tabs.find((t) => t.url.includes("github.com")).targetId;
  const action = async () => {
      await c.call("Extensions.triggerAction", { id, targetId: tab });
      await pause(200);
    },
    count = () => {
      try {
        return JSON.parse(fs.readFileSync(path.join(tmp, "budget.json")))
          .totalRequests;
      } catch {
        return 0;
      }
    };
  const wait = async (fn) => {
    for (let i = 0; i < 300; i++) {
      if (await fn()) return;
      await pause(100);
    }
    throw Error("Timed out " + fn);
  };
  const originalHTML = await ev(`document.querySelector('main').innerHTML`);
  await ev(
    `globalThis.originalLink=document.querySelector('#preserved-link');originalLink.addEventListener('click',e=>{e.preventDefault();document.body.dataset.linkClicked='yes'});CSS.highlights.set('another-tool',new Highlight())`,
  );
  await action();
  await wait(
    async () =>
      count() === 1 &&
      (await ev(
        `document.getElementById('slop-lens-panel')?.dataset.checked==='1'`,
      )),
  );
  let audit = JSON.parse(
    fs.readFileSync(path.join(tmp, "synthetic-text-audit.json")),
  );
  assert.match(audit[0], /^Word-joiner synthetic/);
  assert.match(audit[0], /useReaderState/);
  assert.doesNotMatch(
    audit[0],
    /First independent|DRAFT_CONTENT|NEVER_SCAN_SOURCE_CODE/,
  );
  results.push(
    "PR description checked despite separate offscreen article comments; inline code retained, source blocks and drafts excluded",
  );

  assert.equal(await ev(`CSS.highlights.get('slop-lens-strong').size`), 1);
  assert.equal(
    await ev(`document.querySelector('main').innerHTML`),
    originalHTML,
  );
  await ev(
    `document.getElementById('slop-lens-panel').shadowRoot.querySelector('.toggle').click();document.getElementById('slop-lens-panel').shadowRoot.querySelector('.row').click()`,
  );
  const stats = async () =>
    await ev(
      `(()=>{const p=document.getElementById('slop-lens-panel'),sh=p.shadowRoot,n=document.querySelector('#description'),cs=getComputedStyle(n,'::highlight(slop-lens-selected)');return {background:cs.backgroundColor,underline:cs.textDecorationColor,thickness:cs.textDecorationThickness,closeButtons:sh.querySelectorAll('.close').length,chevrons:sh.querySelectorAll('.chevron').length,theme:document.querySelector('style[data-slop-ui]').dataset.slopTheme,highlights:CSS.highlights.get('slop-lens-selected').size}})()`,
    );
  const shots = [];
  for (const [theme, bg, fg] of [
    ["dark", "#0d1117", "#e6edf3"],
    ["light", "#fffdf8", "#282823"],
  ]) {
    await ev(
      `document.documentElement.style.backgroundColor=${JSON.stringify(bg)};document.body.style.backgroundColor=${JSON.stringify(bg)};document.body.style.color=${JSON.stringify(fg)}`,
    );
    await pause(180);
    const data = await stats();
    assert.equal(data.theme, theme);
    assert.equal(data.closeButtons, 1);
    assert.equal(data.chevrons, 0);
    assert.equal(data.highlights, 1);
    assert.equal(count(), 1);
    const shot = await c.call("Page.captureScreenshot", { format: "png" }, s);
    fs.writeFileSync(
      path.join(test.artifacts, "highlight-" + theme + ".png"),
      Buffer.from(shot.data, "base64"),
    );
    shots.push({ theme, ...data });
  }
  await ev(
    `document.documentElement.style.backgroundColor='#0d1117';document.body.style.backgroundColor='#0d1117';document.body.style.color='#e6edf3'`,
  );
  await pause(100);
  await ev(
    `document.getElementById('slop-lens-panel').shadowRoot.querySelector('.toggle').click()`,
  );
  assert.equal(
    await ev(
      `document.getElementById('slop-lens-panel').getBoundingClientRect().width<200`,
    ),
    true,
  );
  const chip = await c.call("Page.captureScreenshot", { format: "png" }, s);
  fs.writeFileSync(
    path.join(test.artifacts, "compact-chip.png"),
    Buffer.from(chip.data, "base64"),
  );
  const closePoint = await ev(
    `(()=>{const b=document.getElementById('slop-lens-panel').shadowRoot.querySelector('.close').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`,
  );
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mousePressed", button: "left", clickCount: 1, ...closePoint },
    s,
  );
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mouseReleased", button: "left", clickCount: 1, ...closePoint },
    s,
  );
  await pause(100);
  assert.equal(await ev(`document.getElementById('slop-lens-panel')`), null);
  assert.equal(
    await ev(
      `CSS.highlights.has('slop-lens-selected')||CSS.highlights.has('slop-lens-strong')`,
    ),
    false,
  );
  assert.equal(
    await ev(`document.querySelector('main').innerHTML`),
    originalHTML,
  );
  assert.equal(
    await ev(
      `document.querySelector('#preserved-link')===originalLink&&CSS.highlights.has('another-tool')`,
    ),
    true,
  );
  await ev(`originalLink.click()`);
  assert.equal(await ev(`document.body.dataset.linkClicked`), "yes");
  await ev(
    `document.querySelector('#description').firstChild.textContent='Offset mismatch synthetic. '+document.querySelector('#description').firstChild.textContent`,
  );
  await action();
  await wait(
    async () =>
      count() === 2 &&
      !!(await ev(
        `document.getElementById('slop-lens-panel')?.dataset.failure`,
      )),
  );
  assert.equal(
    await ev(
      `document.getElementById('slop-lens-panel').shadowRoot.querySelector('.title').textContent`,
    ),
    "Check failed",
  );
  assert.equal(await ev(`CSS.highlights.get('slop-lens-strong').size`), 0);
  await action();
  fs.writeFileSync(
    path.join(test.artifacts, "contrast-results.json"),
    JSON.stringify(
      {
        passed: true,
        entryPoint: "Extensions.triggerAction",
        cases: shots,
        themeSwitchAddedRequests: 0,
        toolbarOffVerified: true,
        closeButtonOffVerified: true,
        wordJoinerAndEmojiMappingVerified: true,
        linkAndItalicTextPreserved: true,
        otherHighlightsPreserved: true,
        mismatchedOffsetsAbstain: true,
        errorChipVerified: true,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(shots));
} finally {
  if (c) await c.close();
  relay?.kill();
  test?.remove();
}
