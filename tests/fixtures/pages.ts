import fs from "node:fs";
import path from "node:path";
import * as F from "./articles";
const base = path.resolve(import.meta.dirname, "../..");
export async function writePages(
  output: string,
  sourceRoot = path.resolve(
    base,
    process.env.SLOP_EXTENSION_SOURCE || "extension",
  ),
) {
  const built = await Bun.build({
    entrypoints: [path.join(import.meta.dirname, "offline.ts")],
    target: "browser",
    format: "iife",
  });
  if (!built.success)
    throw new AggregateError(built.logs, "Offline fixture build failed");
  const bundle = await built.outputs[0]!.text();
  const icon = fs
    .readFileSync(path.join(sourceRoot, "icons/mark.svg"), "utf8")
    .trim();
  const favicon =
    "data:image/svg+xml;base64," + Buffer.from(icon).toString("base64");
  const css = `
* {
  box-sizing: border-box;
}
html {
  background: #f5f2e9;
  color: #282823;
  scroll-behavior: smooth;
}
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, Arial, sans-serif;
}
.mast {
  max-width: 1110px;
  margin: auto;
  padding: 28px 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid #ddd9cf;
}
.brand {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.6px;
}
.brand i {
  color: #4f46e5;
  font-style: normal;
  margin-right: 8px;
}
.tiny {
  font:
    10px ui-monospace,
    monospace;
  letter-spacing: 1.5px;
  color: #69675f;
}
.intro {
  max-width: 1110px;
  padding: 42px 44px 32px;
  margin: auto;
  display: grid;
  grid-template-columns: 1fr 325px;
  gap: 60px;
}
.intro h1 {
  font:
    44px/1.07 Georgia,
    serif;
  letter-spacing: -1.6px;
  font-weight: 400;
  margin: 12px 0 16px;
  max-width: 520px;
}
.intro p {
  color: #69675f;
  font-size: 13px;
  line-height: 1.8;
  max-width: 420px;
}
.controls {
  align-self: center;
  padding: 20px 22px;
  background: #fffdf8;
  border: 1px solid #ddd9cf;
  border-radius: 12px;
}
.controls button {
  background: #4f46e5;
  color: #faf8ef;
  border: 0;
  padding: 12px 16px;
  border-radius: 8px;
  font:
    12px -apple-system,
    sans-serif;
  cursor: pointer;
  width: 100%;
  display: flex;
  justify-content: space-between;
}
.controls button:hover {
  background: #4338ca;
}
.controls button:focus-visible {
  outline: 3px solid #6366f1;
  outline-offset: 3px;
}
.controls p {
  font:
    11px/1.7 -apple-system,
    sans-serif;
  margin: 12px 0 0;
}
.lamp {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #cfac66;
  display: inline-block;
  margin-right: 6px;
}
.desk {
  max-width: 1110px;
  margin: 0 auto 70px;
  padding: 0 44px;
  display: grid;
  grid-template-columns: 170px 1fr;
  gap: 56px;
}
.rail {
  border-top: 1px solid #ddd9cf;
  padding-top: 22px;
  font-size: 11px;
  line-height: 1.8;
  color: #69675f;
}
.rail strong {
  display: block;
  font-size: 11px;
  color: #282823;
  font-weight: 500;
  margin-bottom: 6px;
}
.switch {
  display: block;
  border: 0;
  background: transparent;
  color: #69675f;
  padding: 8px 0;
  font:
    11px -apple-system,
    sans-serif;
  cursor: pointer;
  text-align: left;
  text-decoration: underline;
  text-underline-offset: 4px;
}
.paper {
  background: #fffdf8;
  border: 1px solid #ddd9cf;
  border-radius: 12px;
  box-shadow: 0 12px 36px #3b3c2205;
  padding: 42px 56px 48px;
  max-width: 760px;
}
.kicker {
  color: #69675f;
  font:
    9px ui-monospace,
    monospace;
  letter-spacing: 1.8px;
}
article h2 {
  font:
    34px/1.15 Georgia,
    serif;
  letter-spacing: -0.8px;
  font-weight: 400;
  margin: 14px 0 12px;
}
.meta {
  font:
    10px -apple-system,
    sans-serif;
  color: #69675f;
  border-bottom: 1px solid #ebe7dc;
  padding-bottom: 22px;
  margin-bottom: 26px;
}
article p {
  font:
    16px/1.82 Georgia,
    serif;
  color: #4d4b45;
  margin: 0 0 20px;
}
article a {
  color: inherit;
  text-decoration-color: #aaa99b;
}
article p:last-child {
  margin-bottom: 0;
}
.hint {
  font:
    10px/1.7 -apple-system,
    sans-serif;
  color: #69675f;
  margin-top: 25px;
}
.badge {
  border: 1px solid #dcd7f1;
  border-radius: 5px;
  color: #4f46e5;
  padding: 5px 8px;
  font:
    9px ui-monospace,
    monospace;
  letter-spacing: 0.6px;
}
@media (max-width: 800px) {
  .mast {
    padding: 22px;
  }
  .intro {
    padding: 26px 22px;
    grid-template-columns: 1fr;
    gap: 10px;
  }
  .intro h1 {
    font-size: 36px;
  }
  .desk {
    padding: 0 18px;
    grid-template-columns: 1fr;
    gap: 20px;
  }
  .rail {
    display: none;
  }
  .paper {
    padding: 28px 25px;
  }
  .tiny {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  html {
    scroll-behavior: auto;
  }
}
`;
  function doc(name: "mixed" | "quiet", withControls = true) {
    const paras = F[name],
      title =
        name === "mixed"
          ? "A Saturday at the repair café"
          : "The longer way around";
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"><title>Slop Lens · offline interactive demo</title><link rel="icon" href="${favicon}"><style>${css}</style></head><body><header class="mast"><span class="brand"><i>${icon.replace('viewBox="0 0 24 24"', 'viewBox="0 0 24 24" width="23" height="23" style="vertical-align:middle"')}</i> slop lens</span><span class="tiny">A LITTLE CONTEXT. THE SAME WEB.</span><span class="badge">SIMULATED / OFFLINE</span></header><section class="intro"><div><div class="tiny">01 / AN INTERACTIVE PROTOTYPE</div><h1>Read with a little<br>more context.</h1><p>Scan, then click a highlight for its details.</p></div><div class="controls">${withControls ? '<button id="toggle"><span>◉ &nbsp; Scan this article</span><span>↗</span></button>' : "<strong>Click Slop Lens in Chrome’s toolbar</strong>"}<p><span class="lamp"></span>Scripted results on a synthetic mixed article.<br>No network or credits. ${withControls ? "This button demonstrates the overlay; the extension uses Chrome’s toolbar." : ""}</p></div></section><div class="desk"><aside class="rail"><strong>THE READING ROOM</strong>Amber marks strong AI-generated signals.<br>Open the chip to explore every checked passage.${withControls ? '<button class="switch" id="mixed">Mixed sample ↗</button><button class="switch" id="quiet">Quiet sample ↗</button>' : ""}<div class="hint">INDEPENDENT PROTOTYPE<br>Not affiliated with Pangram.</div></aside><main class="paper"><article id="article"><div class="kicker">FIELD NOTES / SYNTHETIC SAMPLE</div><h2 id="article-title">${title}</h2><div class="meta">A fabricated story · prepared for this demo · ~3 min read</div><div id="prose">${paras.map((p, i) => `<p>${i === 2 ? p.replace("Café, naïve", "<em>Café, naïve</em>") : i === 1 ? p.replace("everyday objects", '<a href="#article-title" id="fixture-link">everyday <em>objects</em></a>') : p}</p>`).join("")}</div></article></main></div>${
      withControls ? `<script>${bundle}</script>` : ""
    }</body></html>`;
  }

  fs.mkdirSync(output, { recursive: true });
  const demo = path.join(output, "offline.html"),
    article = path.join(output, "article.html");
  fs.writeFileSync(demo, doc("mixed"));
  fs.writeFileSync(article, doc("mixed", false));
  return { demo, article };
}
