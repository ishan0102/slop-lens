import type {
  ValidatedWindow,
  ScanEntry,
  PanelData,
  UICallbacks,
} from "./types";
const mark =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#4F46E5"/><path d="M17 7.3c-1.1-1-2.6-1.5-4.3-1.5-2.8 0-4.7 1.3-4.7 3.2 0 4.4 8.2 1.5 8.2 6 0 1.9-1.9 3.2-4.8 3.2-1.9 0-3.5-.6-4.6-1.7" fill="none" stroke="#FFFDF8" stroke-width="2.6" stroke-linecap="round"/></svg>';
const label = (w: ValidatedWindow) =>
  ({
    "AI-Generated": "AI-generated",
    "AI-Assisted": "AI-assisted",
    Human: "Human-written",
    Unclassified: "Unclassified",
  })[w.label] || "Unclassified";
const percent = (p: number) =>
  p > 0 && p < 0.005
    ? "<0.5%"
    : new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(
        p * 100,
      ) + "%";
const family = (w: ValidatedWindow) =>
  w.label === "AI-Generated"
    ? "generated"
    : w.label === "AI-Assisted"
      ? "assisted"
      : w.label === "Human"
        ? "human"
        : "unknown";
export function createUI({ onSelect, onJump, onClose }: UICallbacks) {
  let selected: string | null = null;
  let filter: "signals" | "all" = "signals";
  let expanded = false,
    lastSignature = "";
  let data: PanelData = {
    entries: [],
    source: "live",
    count: 0,
    checked: 0,
    words: 0,
    reused: 0,
    short: 0,
    failure: "",
    busy: false,
  };
  let hoverEntry: string | null = null,
    pendingHover: string | null = null;
  let hoverTimer = 0,
    hoverHideTimer = 0;
  let hoverPoint: { x: number; y: number } | null = null;
  const panel = document.createElement("div");
  panel.id = "slop-lens-panel";
  panel.dataset.slopUi = "";
  panel.style.cssText =
    "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;display:block;";
  const sh = panel.attachShadow({ mode: "open" });
  sh.innerHTML = `<style>
:host {
color-scheme: light;
--canvas: #f5f2e9;
--surface: #fffdf8;
--text: #282823;
--muted: #69675f;
--line: #ddd9cf;
--accent: #4f46e5;
--tint: #eae6fa;
}
* {
box-sizing: border-box;
}
button {
font: inherit;
color: inherit;
cursor: pointer;
}
button:focus-visible {
outline: 2px solid var(--accent);
outline-offset: 2px;
}
button:disabled {
opacity: 0.4;
cursor: default;
}
svg {
width: 20px;
height: 20px;
display: block;
}
.shell {
background: var(--surface);
color: var(--text);
border: 1px solid var(--line);
border-radius: 12px;
box-shadow: 0 4px 18px #28282310;
font:
  13px/1.5 -apple-system,
  BlinkMacSystemFont,
  Inter,
  sans-serif;
font-variant-numeric: tabular-nums;
}
.bar {
display: flex;
align-items: center;
justify-content: space-between;
gap: 3px;
padding: 4px;
}
.toggle {
display: flex;
align-items: center;
gap: 8px;
background: none;
border: 0;
border-radius: 8px;
padding: 6px 8px;
}
.toggle:hover,
.back:hover,
.close:hover {
background: #f1efe9;
}
.close {
display: grid;
place-items: center;
flex: none;
width: 28px;
height: 28px;
padding: 0;
border: 0;
border-radius: 8px;
background: none;
color: var(--muted);
}
.close svg {
width: 14px;
height: 14px;
}
.mark {
color: var(--accent);
}
.title {
white-space: nowrap;
font-weight: 500;
}
.sim {
font-size: 10px;
color: var(--muted);
}
.info {
max-height: calc(100dvh - 86px);
overflow: auto;
width: 344px;
max-width: calc(100vw - 34px);
border-top: 1px solid var(--line);
}
.info[hidden],
.tip[hidden] {
display: none;
}
.head {
padding: 16px 16px 12px;
}
.heading {
font-size: 15px;
font-weight: 550;
letter-spacing: -0.2px;
}
.mode,
.sub {
font-size: 11px;
color: var(--muted);
}
.mode {
margin-top: 2px;
}
.sub {
margin-top: 8px;
}
.tabs {
display: flex;
gap: 4px;
margin: 0 16px 10px;
padding: 3px;
background: #f1efe9;
border-radius: 8px;
}
.tabs button {
flex: 1;
border: 0;
border-radius: 6px;
background: none;
padding: 5px 8px;
color: var(--muted);
font-size: 12px;
}
.tabs button[aria-selected="true"] {
background: var(--surface);
color: var(--text);
box-shadow: 0 1px 3px #2828230a;
}
.list {
max-height: min(320px, 48vh);
overflow: auto;
padding: 0 8px 6px;
scrollbar-width: thin;
scrollbar-color: #d6d2c8 transparent;
}
.row {
display: block;
width: 100%;
padding: 10px 8px;
text-align: left;
border: 0;
border-radius: 8px;
background: none;
}
.row:hover {
background: #f1efe9;
}
.row + .row {
border-top: 1px solid #ddd9cf66;
}
.rowtop {
display: flex;
align-items: center;
gap: 6px;
font-size: 12px;
font-weight: 500;
}
.dot {
width: 5px;
height: 5px;
border-radius: 50%;
background: #a6a39b;
flex: none;
}
.generated .dot {
background: #b9832f;
}
.assisted .dot {
background: #8e86ca;
}
.score {
margin-left: auto;
font-size: 11px;
font-weight: 400;
color: var(--muted);
}
.excerpt {
margin-top: 4px;
font-size: 12px;
line-height: 1.5;
color: var(--muted);
display: -webkit-box;
-webkit-line-clamp: 2;
-webkit-box-orient: vertical;
overflow: hidden;
}
.empty {
padding: 16px 8px 22px;
color: var(--muted);
font-size: 12px;
}
.detail {
padding: 0 16px 14px;
font-size: 11px;
color: var(--muted);
}
.detail:empty {
display: none;
}
.note {
margin-top: 6px;
}
.back {
display: inline-flex;
align-items: center;
gap: 5px;
border: 0;
background: none;
padding: 4px 6px;
margin: -4px 0 10px -6px;
border-radius: 6px;
font-size: 11px;
color: var(--muted);
}
.classification {
font-size: 18px;
font-weight: 550;
letter-spacing: -0.3px;
}
.classification-sub {
font-size: 11px;
color: var(--muted);
margin-top: 3px;
}
.quote {
margin: 0 16px 16px;
padding: 12px;
background: var(--canvas);
border: 1px solid #e8e3d8;
border-radius: 8px;
color: #4d4b45;
font-size: 13px;
line-height: 1.65;
max-height: 160px;
overflow: auto;
white-space: pre-wrap;
scrollbar-width: thin;
}
.scores {
padding: 0 16px 16px;
}
.score-row {
display: grid;
grid-template-columns: 84px 1fr 42px;
gap: 10px;
align-items: center;
font-size: 11px;
margin: 8px 0;
}
.track {
height: 4px;
background: #eae7e0;
border-radius: 9px;
overflow: hidden;
}
.fill {
height: 100%;
border-radius: 9px;
background: #b9b3e3;
}
.score-row:last-child .fill {
background: #6366f1;
}
.value {
text-align: right;
color: var(--muted);
}
.confidence {
font-size: 12px;
color: var(--muted);
}
.jump {
display: block;
margin: 0 16px 16px;
width: calc(100% - 32px);
padding: 8px 12px;
border: 1px solid #dcd7f1;
border-radius: 8px;
background: #f2effb;
color: #4f46e5;
font-size: 12px;
}
.jump:hover {
background: #eae6fa;
}
.tip {
position: fixed;
max-width: 250px;
padding: 7px 10px;
border: 1px solid var(--line);
border-radius: 8px;
background: var(--surface);
box-shadow: 0 3px 12px #28282312;
color: var(--text);
font:
  11px/1.5 -apple-system,
  sans-serif;
pointer-events: none;
}
.tip small {
display: block;
color: var(--muted);
font-size: 10px;
}
.scan .mark {
opacity: 0.5;
}
.scan .mark svg {
animation: breathe 1s ease-in-out infinite alternate;
}
@keyframes breathe {
to {
  opacity: 0.4;
}
}
@media (prefers-reduced-motion: reduce) {
.scan .mark svg {
  animation: none;
}
}
@media (max-width: 480px) {
.info {
  width: min(344px, calc(100vw - 34px));
}
.list {
  max-height: 42vh;
}
}
</style><div class="shell"><div class="bar"><button class="toggle" aria-expanded="false" title="Slop Lens details"><span class="mark">${mark}</span><span class="title" role="status" aria-live="polite"></span><span class="sim"></span></button><button class="close" type="button" aria-label="Turn off Slop Lens" title="Turn off"><svg aria-hidden="true" viewBox="0 0 16 16" fill="none"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button></div><div class="info" role="region" aria-label="Slop Lens details" hidden></div></div><div class="tip" hidden></div>`;
  document.documentElement.append(panel);
  const info = sh.querySelector<HTMLElement>(".info")!;
  function sourceText() {
    return data.source === "live"
      ? "Live · Pangram"
      : data.source === "stub"
        ? "Simulated · relay stub"
        : "Simulated · offline";
  }
  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls?: string,
    text?: string,
  ) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function select(id: string) {
    selected = id;
    expanded = true;
    filter = "all";
    onSelect(id);
    renderDetails(true);
    syncExpanded();
    sh.querySelector<HTMLElement>(".back")?.focus({ preventScroll: true });
  }
  function syncExpanded() {
    info.hidden = !expanded;
    sh.querySelector<HTMLElement>(".toggle")!.setAttribute(
      "aria-expanded",
      String(expanded),
    );
    if (!expanded) {
      selected = null;
      onSelect(null);
    }
  }
  function renderDetails(force = false) {
    if (!expanded) return;
    const entry = data.entries.find((e) => e.id === selected);
    if (selected && !entry) {
      selected = null;
      onSelect(null);
    }
    const signature = JSON.stringify([
      selected,
      filter,
      data.entries.map((e) => [
        e.id,
        e.window.label,
        e.window.probabilities,
        e.window.text,
      ]),
      data.words,
      data.failure,
      data.short,
      data.source,
    ]);
    if (!force && signature === lastSignature) return;
    lastSignature = signature;
    const focused = (sh.activeElement as HTMLElement | null)?.dataset.entry;
    info.replaceChildren();
    const head = el("div", "head");
    if (entry) {
      const back = el("button", "back", "← Back");
      back.onclick = () => {
        selected = null;
        onSelect(null);
        renderDetails(true);
        sh.querySelector<HTMLElement>(
          ".tabs button[aria-selected=true]",
        )?.focus();
      };
      head.append(
        back,
        el("div", "classification", label(entry.window)),
        el("div", "classification-sub", sourceText()),
      );
      info.append(head, el("blockquote", "quote", entry.window.text));
      const scores = el("div", "scores");
      const probabilities = entry.window.probabilities;
      if (probabilities) {
        ["Human-written", "AI-assisted", "AI-generated"].forEach((name, i) => {
          const row = el("div", "score-row"),
            track = el("div", "track"),
            fill = el("div", "fill");
          fill.style.width = probabilities[i]! * 100 + "%";
          track.append(fill);
          row.append(
            el("span", "", name),
            track,
            el("span", "value", percent(probabilities[i]!)),
          );
          scores.append(row);
        });
      } else
        scores.append(
          el(
            "div",
            "confidence",
            entry.window.confidence
              ? entry.window.confidence + " confidence"
              : "Scores unavailable",
          ),
        );
      const jump = el("button", "jump", "Show on page ↗");
      jump.onclick = () => onJump(entry.id);
      info.append(scores, jump);
    } else {
      head.append(
        el("div", "mode", sourceText()),
        el(
          "div",
          "sub",
          data.words + " words checked" + (data.reused ? " · cached" : ""),
        ),
      );
      info.append(head);
      const tabs = el("div", "tabs");
      tabs.setAttribute("role", "tablist");
      tabs.setAttribute("aria-label", "Checked passages");
      for (const [value, text] of [
        ["signals", "Signals"],
        ["all", "All checked"],
      ] as const) {
        const b = el("button", "", text);
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", String(filter === value));
        b.onclick = () => {
          filter = value;
          renderDetails(true);
          sh.querySelector<HTMLElement>(
            ".tabs button[aria-selected=true]",
          )?.focus({
            preventScroll: true,
          });
        };
        tabs.append(b);
      }
      tabs.onkeydown = (e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const target =
          e.key === "ArrowLeft" || e.key === "Home"
            ? tabs.firstElementChild
            : tabs.lastElementChild;
        (target as HTMLButtonElement).click();
        sh.querySelector<HTMLElement>(
          ".tabs button[aria-selected=true]",
        )?.focus();
      };
      info.append(tabs);
      const list = el("div", "list"),
        entries = data.entries.filter(
          (e) => filter === "all" || e.window.strong,
        );
      for (const e of entries) {
        const row = el("button", "row " + family(e.window));
        row.dataset.entry = e.id;
        const top = el("div", "rowtop");
        top.append(el("span", "dot"), el("span", "", label(e.window)));
        if (e.window.probabilities) {
          const index = {
            Human: 0,
            "AI-Assisted": 1,
            "AI-Generated": 2,
            Unclassified: undefined,
          }[e.window.label];
          if (index !== undefined)
            top.append(
              el("span", "score", percent(e.window.probabilities[index]!)),
            );
        } else if (e.window.confidence)
          top.append(el("span", "score", e.window.confidence));
        row.append(
          top,
          el("div", "excerpt", e.window.text.replace(/\s+/g, " ").trim()),
        );
        row.onclick = () => select(e.id);
        list.append(row);
      }
      if (!entries.length)
        list.append(
          el(
            "div",
            "empty",
            filter === "signals" ? "No strong signals" : "Nothing checked yet",
          ),
        );
      info.append(list);
      const detail = el(
        "div",
        "detail",
        data.failure ||
          (data.short ? data.short + " under 50 words · unchecked" : ""),
      );
      info.append(detail);
    }
    if (focused) {
      [...sh.querySelectorAll<HTMLElement>("[data-entry]")]
        .find((n) => n.dataset.entry === focused)
        ?.focus({ preventScroll: true });
    }
  }
  sh.querySelector<HTMLElement>(".close")!.onclick = onClose;
  sh.querySelector<HTMLElement>(".toggle")!.onclick = () => {
    expanded = !expanded;
    syncExpanded();
    renderDetails(true);
  };
  function dismissHover() {
    clearTimeout(hoverTimer);
    clearTimeout(hoverHideTimer);
    hoverTimer = 0;
    hoverHideTimer = 0;
    hoverEntry = null;
    pendingHover = null;
    hoverPoint = null;
    sh.querySelector<HTMLElement>(".tip")!.hidden = true;
  }
  function positionHover() {
    if (!hoverPoint) return;
    const tip = sh.querySelector<HTMLElement>(".tip")!;
    tip.style.left =
      Math.max(
        8,
        Math.min(hoverPoint.x + 14, innerWidth - tip.offsetWidth - 8),
      ) + "px";
    tip.style.top =
      Math.max(
        8,
        Math.min(hoverPoint.y + 18, innerHeight - tip.offsetHeight - 8),
      ) + "px";
  }
  function showHover(e: ScanEntry) {
    pendingHover = null;
    hoverEntry = e.id;
    const tip = sh.querySelector<HTMLElement>(".tip")!;
    tip.replaceChildren(
      el("div", "", label(e.window)),
      el("small", "", sourceText()),
    );
    tip.hidden = false;
    positionHover();
  }
  function hover(id: string | null, x: number, y: number) {
    const e = data.entries.find((e) => e.id === id);
    hoverPoint = { x, y };
    if (hoverEntry) positionHover();
    if (!e) {
      clearTimeout(hoverTimer);
      pendingHover = null;
      if (hoverEntry && !hoverHideTimer)
        hoverHideTimer = window.setTimeout(() => {
          hoverHideTimer = 0;
          dismissHover();
        }, 140);
      return;
    }
    clearTimeout(hoverHideTimer);
    hoverHideTimer = 0;
    if (hoverEntry === id || pendingHover === id) return;
    if (hoverEntry) {
      showHover(e);
      return;
    }
    clearTimeout(hoverTimer);
    pendingHover = id;
    hoverTimer = window.setTimeout(() => {
      const current = data.entries.find((n) => n.id === id);
      if (current) showHover(current);
    }, 180);
  }
  return {
    panel,
    update(next: PanelData) {
      data = next;
      if (hoverEntry && !data.entries.some((e) => e.id === hoverEntry))
        dismissHover();
      panel.dataset.checked = String(data.checked);
      panel.dataset.words = String(data.words);
      panel.dataset.source = sourceText();
      panel.dataset.reused = String(data.reused);
      panel.dataset.short = String(data.short);
      panel.dataset.failure = data.failure || "";
      sh.querySelector<HTMLElement>(".shell")!.classList.toggle(
        "scan",
        data.busy,
      );
      sh.querySelector<HTMLElement>(".title")!.textContent =
        data.label ||
        (data.busy
          ? "Scanning…"
          : data.failure
            ? "Check failed"
            : data.count
              ? `${data.count} signal${data.count === 1 ? "" : "s"}`
              : data.checked
                ? `${data.checked} checked`
                : "On · waiting for text");
      sh.querySelector<HTMLElement>(".sim")!.textContent =
        data.source === "live" ? "" : "Simulated";
      renderDetails();
    },
    open: select,
    hover,
    dismissHover,
    collapse() {
      if (!expanded) return false;
      expanded = false;
      syncExpanded();
      sh.querySelector<HTMLElement>(".toggle")!.focus({ preventScroll: true });
      return true;
    },
    destroy() {
      dismissHover();
      onSelect(null);
      panel.remove();
    },
    get expanded() {
      return expanded;
    },
  };
}
