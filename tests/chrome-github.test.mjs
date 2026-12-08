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
  const html = `<style>body{font:18px/1.8 sans-serif;margin:40px}main{max-width:760px}pre{display:none}</style><main id="js-repo-pjax-container"><section aria-label="Description"><h2>Description</h2><div class="markdown-body safe-html-box"><p id="description">Description opening. ${prose} The <code>useReaderState</code> hook preserves the selected passage. ${prose}</p><pre><code>NEVER_SCAN_SOURCE_CODE</code></pre></div></section><div id="clock"></div><div style="height:1400px"></div><article id="issuecomment-one"><h3>Author one</h3><div class="markdown-body"><p>First independent comment. ${prose}${prose}</p></div></article><article id="issuecomment-two"><h3>Author two</h3><div class="markdown-body"><p>Short comment.</p></div></article><form><div class="markdown-body"><p>DRAFT_CONTENT ${prose}${prose}</p></div></form></main>`;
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
  assert.match(audit[0], /^Description opening/);
  assert.match(audit[0], /useReaderState/);
  assert.doesNotMatch(
    audit[0],
    /First independent|DRAFT_CONTENT|NEVER_SCAN_SOURCE_CODE/,
  );
  results.push(
    "PR description checked despite separate offscreen article comments; inline code retained, source blocks and drafts excluded",
  );
  const point = await ev(
    `(()=>{let r=document.createRange(),n=document.getElementById('description').firstChild;r.setStart(n,0);r.setEnd(n,8);let b=r.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})()`,
  );
  await c.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...point }, s);
  await wait(
    async () =>
      await ev(
        `document.getElementById('slop-lens-panel').shadowRoot.querySelector('.tip').hidden===false`,
      ),
  );
  const tipState = () =>
    ev(
      `(()=>{const tip=document.getElementById('slop-lens-panel').shadowRoot.querySelector('.tip');return {hidden:tip.hidden,left:parseFloat(tip.style.left),top:parseFloat(tip.style.top)}})()`,
    );
  const before = await tipState();
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: point.x + 48, y: point.y },
    s,
  );
  const states = await ev(
    `new Promise(resolve=>{let values=[],n=0,t=setInterval(()=>{document.getElementById('clock').textContent=String(n++);values.push(document.getElementById('slop-lens-panel').shadowRoot.querySelector('.tip').hidden);if(n===12){clearInterval(t);resolve(values)}},40)})`,
  );
  assert.ok(states.every((v) => v === false));
  assert.equal((await tipState()).left, before.left + 48);
  assert.equal(count(), 1);
  results.push(
    "Tooltip follows the cursor while remaining visible through unrelated DOM updates",
  );
  const lines = await ev(
    `(()=>{const r=document.createRange();r.selectNodeContents(document.getElementById('description'));const boxes=[...r.getClientRects()].filter(b=>b.width>10&&b.height>10),a=boxes[0],b=boxes.find(b=>b.top>a.bottom);return {gap:{x:a.x+12,y:(a.bottom+b.top)/2},next:{x:b.x+12,y:b.y+b.height/2}}})()`,
  );
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", ...lines.gap },
    s,
  );
  await pause(40);
  assert.equal((await tipState()).hidden, false);
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", ...lines.next },
    s,
  );
  await pause(70);
  const next = await tipState();
  assert.equal(next.hidden, false);
  assert.ok(Math.abs(next.top - (lines.next.y + 18)) < 1);
  await pause(180);
  assert.equal((await tipState()).hidden, false);
  results.push(
    "Crossing line gaps keeps the label visible and moving without restarting its delay",
  );
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: 1100, y: 80 },
    s,
  );
  await wait(async () => (await tipState()).hidden);
  results.push(
    "Leaving the passage dismisses the label after its short grace period",
  );
  await c.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...point }, s);
  await pause(40);
  await c.call(
    "Input.dispatchMouseEvent",
    { type: "mouseMoved", x: point.x + 60, y: point.y },
    s,
  );
  await wait(async () => !(await tipState()).hidden);
  assert.ok(Math.abs((await tipState()).left - (point.x + 60 + 14)) < 1);
  results.push("Initial hover opens beside the latest cursor position");

  await ev(
    `document.getElementById('issuecomment-one').scrollIntoView({block:'start',behavior:'instant'})`,
  );
  await wait(
    async () =>
      await ev(
        `document.getElementById('slop-lens-panel').shadowRoot.querySelector('.tip').hidden`,
      ),
  );
  await wait(async () => count() === 2);
  audit = JSON.parse(
    fs.readFileSync(path.join(tmp, "synthetic-text-audit.json")),
  );
  assert.match(audit[1], /^First independent comment/);
  assert.doesNotMatch(
    audit[1],
    /Description opening|DRAFT_CONTENT|Short comment/,
  );
  results.push(
    "Scrolling checks comments independently, skips short comments, and dismisses the tooltip",
  );
  await action();
  await pause(300);
  assert.equal(await ev(`document.getElementById('slop-lens-panel')`), null);
  results.push("OFF clears the overlay and pending tooltip timers");
  fs.writeFileSync(
    path.join(test.artifacts, "github-hover-results.json"),
    JSON.stringify(
      {
        passed: true,
        synthetic: true,
        entryPoint: "Extensions.triggerAction",
        reportedPageLayout:
          "GitHub new PR overview: description section plus separate article comment cards",
        results,
      },
      null,
      2,
    ),
  );
  console.log(results.map((x) => "PASS " + x).join("\n"));
} finally {
  if (c) await c.close();
  relay?.kill();
  test?.remove();
}
