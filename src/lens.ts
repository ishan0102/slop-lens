import { errorMessage } from "./protocol";
import * as C from "./core";
import { createUI } from "./ui";
import type {
  LensCallbacks,
  LensOptions,
  ScanState,
  Source,
  TextMap,
  Snapshot,
  ScanEntry,
  ScanRecord,
  DetectionResponse,
} from "./types";
const skip =
  'nav,aside,footer,header,form,input,textarea,select,button,pre,script,style,noscript,iframe,[hidden],[aria-hidden="true"],[contenteditable]:not([contenteditable="false"]),[role="navigation"],[role="textbox"],[data-slop-ui],.gmail_quote,.gmail_signature';
function excluded(el: Element | null, boundary: Element) {
  if (!el) return true;
  if (
    el.closest(skip) ||
    (el.closest("code") && location.hostname !== "github.com")
  )
    return true;
  for (
    let e: Element | null = el;
    e && e !== boundary.parentElement;
    e = e.parentElement
  ) {
    const s = getComputedStyle(e);
    if (
      s.display === "none" ||
      s.visibility !== "visible" ||
      Number(s.opacity) === 0
    )
      return true;
  }
  return !el.getClientRects().length;
}
function readBlocks(
  blocks: HTMLElement[],
  boundary: HTMLElement,
  limit = 1000,
): Snapshot {
  let text = "",
    map: TextMap = [];
  for (const block of blocks) {
    if (excluded(block, boundary)) continue;
    let out = "",
      local: TextMap = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode as Text;
      if (excluded(n.parentElement, boundary)) continue;
      for (let i = 0; i < n.data.length; i++) {
        const ch = n.data[i]!;
        if (/\s/u.test(ch)) {
          if (out && !out.endsWith(" ")) {
            out += " ";
            local.push({ node: n, start: i, end: i + 1 });
          }
        } else {
          out += ch;
          local.push({ node: n, start: i, end: i + 1 });
        }
      }
    }
    if (out.endsWith(" ")) {
      out = out.slice(0, -1);
      local.pop();
    }
    if (!out) continue;
    if (text) {
      text += "\n\n";
      map.push(null, null);
    }
    text += out;
    for (const entry of local) map.push(entry);
    if (text.length > 250000) {
      text = text.slice(0, 250000);
      map = map.slice(0, 250000);
      break;
    }
  }
  const matches = [...text.matchAll(/\S+/gu)],
    total = matches.length;
  if (total > limit) {
    const end = matches[limit - 1]!.index + matches[limit - 1]![0].length;
    text = text.slice(0, end);
    map = map.slice(0, end);
  }
  return {
    text,
    map,
    total,
    checked: C.words(text),
    blocks: blocks.length,
    article: boundary,
  };
}
function proseBlocks(el: HTMLElement) {
  const blocks = [
    ...el.querySelectorAll<HTMLElement>("p,li,blockquote"),
  ].filter((b) => !b.querySelector<HTMLElement>("p,li,blockquote"));
  return blocks.length ? blocks : [el];
}
const inView = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < innerHeight;
};
function slices(snap: Snapshot, visibleOnly = true) {
  const words = [...snap.text.matchAll(/\S+/gu)],
    units: Snapshot[] = [];
  // Stable chunks let newly visible article sections reuse previous work.
  for (let i = 0; i < words.length; i += 900) {
    const remaining = words.length - i;
    const count = remaining <= 1000 ? remaining : 900;
    if (count < 50) break;
    const start = words[i]!.index,
      end = words[i + count - 1]!.index + words[i + count - 1]![0].length;
    const map = snap.map.slice(start, end),
      text = snap.text.slice(start, end);
    let visible = true;
    if (visibleOnly) {
      try {
        visible = [...makeRange(map, 0, map.length).getClientRects()].some(
          (r) => r.bottom > 0 && r.top < innerHeight,
        );
      } catch {
        visible = false;
      }
    }
    if (visible) units.push({ ...snap, text, map, checked: count, part: i });
    if (count === remaining) break;
  }
  return units;
}
function extract({ continuous = false } = {}) {
  let containers: HTMLElement[] = [],
    kind = "article",
    short = 0,
    total = 0;
  if (location.hostname === "github.com") {
    containers = [
      ...document.querySelectorAll<HTMLElement>(".markdown-body"),
    ].filter((e) => !excluded(e, e) && !e.closest(".js-preview-body"));
    containers = containers.filter(
      (e) => !containers.some((p) => p !== e && p.contains(e)),
    );
    kind = "discussion";
  } else if (location.hostname === "mail.google.com") {
    // Expanded message bodies only. Inbox snippets, subjects, recipient headers,
    // attachments, composer fields and quoted messages are never selected.
    containers = [
      ...document.querySelectorAll<HTMLElement>(
        ".a3s.aiL,[data-slop-email-body]",
      ),
    ].filter((e) => !excluded(e, e));
    kind = "email";
  } else {
    containers = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid="tweet"],shreddit-post,.feed-shared-update-v2,[role="feed"] article,[role="feed"] [role="article"],[data-feed-post]',
      ),
    ];
    if (!containers.length) {
      const articles = [
        ...document.querySelectorAll<HTMLElement>(
          'main article,[role="main"] article',
        ),
      ];
      if (articles.length > 1) containers = articles;
    }
    containers = containers.filter(
      (e, i) => !containers.some((p, j) => j !== i && p.contains(e)),
    );
    if (containers.length) kind = "feed";
  }
  if (kind !== "article") {
    const units: Snapshot[] = [];
    for (const post of containers) {
      if (excluded(post, post) || !inView(post)) continue;
      const body =
        kind === "email" || kind === "discussion"
          ? post
          : post.querySelector<HTMLElement>(
              '[data-testid="tweetText"],[slot="text-body"],.update-components-text,[data-post-body]',
            ) || post;
      const snap = readBlocks(
        body === post ? proseBlocks(body) : [body],
        post,
        50000,
      );
      total += snap.total;
      if (snap.total < 50) {
        short++;
        continue;
      }
      units.push(...slices(snap, continuous));
    }
    if (!continuous && !units.length)
      throw Error("No visible passage has 50 words yet.");
    return {
      units,
      kind,
      feed: kind === "feed",
      checked: units.reduce((n, u) => n + u.checked, 0),
      total,
      short,
      privateCount: 0,
      unchecked: 0,
      text: units.map((u) => u.text).join("\n\n"),
    };
  }
  const candidates = [
    ...document.querySelectorAll<HTMLElement>(
      'article,[itemprop="articleBody"],.post-content,.entry-content,.article-body,[role="main"],main,#content',
    ),
  ].filter((e) => !excluded(e, e));
  const ranked = candidates.sort(
    (a, b) => b.innerText.length - a.innerText.length,
  );
  const article =
    ranked.find((e) => e.tagName === "ARTICLE") || ranked[0] || document.body;
  const snap = readBlocks(
    proseBlocks(article),
    article,
    continuous ? 50000 : 1000,
  );
  if (snap.checked < 50 && !continuous)
    throw Error("At least 50 words are needed.");
  const units = continuous ? slices(snap) : snap.checked >= 50 ? [snap] : [];
  return {
    ...snap,
    units,
    kind,
    feed: false,
    short: snap.checked < 50 ? 1 : 0,
    privateCount: 0,
    unchecked: 0,
  };
}
export function makeRange(map: TextMap, start: number, end: number) {
  while (start < end && !map[start]) start++;
  while (end > start && !map[end - 1]) end--;
  if (start >= end) throw Error("Window cannot be mapped to article.");
  const a = map[start]!,
    b = map[end - 1]!,
    r = document.createRange();
  if (!a.node.isConnected || !b.node.isConnected)
    throw Error("Article changed before highlights were ready.");
  r.setStart(a.node, a.start);
  r.setEnd(b.node, b.end);
  return r;
}
export function createLens({ detect, onState = () => {} }: LensCallbacks) {
  let state: ScanState = "off";
  let active = false,
    busy = false,
    epoch = 0,
    failure = "",
    short = 0,
    checked = 0,
    totalWords = 0,
    reused = 0,
    dirty = false;
  let panel: HTMLDivElement | null = null;
  let ui: ReturnType<typeof createUI> | null = null;
  let style: HTMLStyleElement | undefined;
  let observer: MutationObserver | undefined,
    themeObserver: MutationObserver | undefined;
  let timer: number | undefined, debounce: number | undefined;
  let options: LensOptions = {};
  let source: Source = "live";
  const cache = new Map<string, DetectionResponse>(),
    failed = new Set<string>(),
    records = new Map<string, ScanRecord>(),
    nodeIds = new WeakMap<HTMLElement, number>();
  let sequence = 0,
    selected: string | null = null,
    pointerFrame = 0;
  const announce = (s: ScanState) => {
    state = s;
    onState(
      s,
      [...records.values()].reduce((n, r) => n + r.spans.length, 0),
    );
  };
  const keyFor = (unit: Snapshot) => {
    if (!nodeIds.has(unit.article)) nodeIds.set(unit.article, ++sequence);
    return nodeIds.get(unit.article) + ":" + (unit.part || 0);
  };
  const mappedStillValid = (unit: Snapshot) =>
    unit.map.every(
      (m, i) =>
        !m ||
        (m.node.isConnected &&
          m.start < m.node.data.length &&
          (/\s/u.test(m.node.data[m.start]!) ? " " : m.node.data[m.start]) ===
            unit.text[i]),
    );
  function paint() {
    const ranges: Range[] = [];
    for (const [key, r] of records) {
      if (!mappedStillValid(r.unit)) {
        records.delete(key);
        continue;
      }
      try {
        ranges.push(
          ...r.spans.map((w) => makeRange(r.unit.map, w.start, w.end)),
        );
      } catch {
        records.delete(key);
      }
    }
    if (CSS.highlights)
      CSS.highlights.set("slop-lens-strong", new Highlight(...ranges));
    return ranges.length;
  }
  function entries(): ScanEntry[] {
    return [...records.entries()].flatMap(([key, r]) =>
      r.windows.map((window, i) => ({
        id: key + ":" + i,
        window,
        unit: r.unit,
        version: r.version,
      })),
    );
  }
  const themeMedia = matchMedia("(prefers-color-scheme: dark)");
  function darkSurface(element: Element | null) {
    for (let e = element; e; e = e.parentElement) {
      const color = getComputedStyle(e).backgroundColor,
        values = color.match(/[\d.]+/g)?.map(Number);
      if (
        !color.startsWith("rgb") ||
        !values ||
        values.length < 3 ||
        (values[3] ?? 1) < 0.8
      )
        continue;
      const linear = values.slice(0, 3).map((v) => {
        v /= 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return (
        0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]! < 0.3
      );
    }
    const values = getComputedStyle(element || document.body)
      .color.match(/[\d.]+/g)
      ?.map(Number);
    return values && values.length >= 3
      ? values.slice(0, 3).reduce((a, b) => a + b, 0) > 450
      : themeMedia.matches;
  }
  function syncSelectionStyle() {
    const rule = style?.sheet?.cssRules[1];
    if (!(rule instanceof CSSStyleRule) || !style) return;
    const entry = entries().find((e) => e.id === selected);
    let dark = false;
    if (entry && mappedStillValid(entry.unit)) {
      try {
        dark = darkSurface(
          makeRange(entry.unit.map, entry.window.start, entry.window.end)
            .startContainer.parentElement,
        );
      } catch {}
    }
    rule.style.setProperty(
      "background-color",
      dark ? "rgba(139,92,246,.40)" : "rgba(99,102,241,.16)",
    );
    rule.style.setProperty(
      "text-decoration-color",
      dark ? "rgb(196,181,253)" : "rgba(99,102,241,.35)",
    );
    rule.style.setProperty("text-decoration-thickness", dark ? "2px" : "1px");
    style.dataset.slopTheme = dark ? "dark" : "light";
  }
  function select(id: string | null) {
    selected = id;
    CSS.highlights?.delete("slop-lens-selected");
    const entry = entries().find((e) => e.id === id);
    if (entry && mappedStillValid(entry.unit)) {
      try {
        CSS.highlights.set(
          "slop-lens-selected",
          new Highlight(
            makeRange(entry.unit.map, entry.window.start, entry.window.end),
          ),
        );
      } catch {}
    }
    syncSelectionStyle();
  }
  function jump(id: string) {
    const e = entries().find((e) => e.id === id);
    if (e) {
      select(id);
      const range = makeRange(e.unit.map, e.window.start, e.window.end);
      range.startContainer.parentElement?.scrollIntoView({
        block: "center",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }
  }
  function render(label?: string) {
    const count = paint();
    if (!ui) {
      ui = createUI({
        onSelect: select,
        onJump: jump,
        onClose: hide,
      });
      panel = ui.panel;
    }
    ui.update({
      entries: entries(),
      count,
      checked,
      words: totalWords,
      reused,
      short,
      failure,
      source,
      busy,
      label,
    });
  }
  function hitAt(x: number, y: number, target: EventTarget | null) {
    for (const e of entries()) {
      if (
        !e.window.strong ||
        !(target instanceof Node) ||
        !e.unit.article.contains(target)
      )
        continue;
      try {
        const range = makeRange(e.unit.map, e.window.start, e.window.end);
        if (
          [...range.getClientRects()].some(
            (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
          )
        )
          return e.id;
      } catch {}
    }
    return null;
  }
  function hover(event: MouseEvent) {
    if (pointerFrame) cancelAnimationFrame(pointerFrame);
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      if (ui) {
        const id =
          event.target instanceof Element &&
          event.target.closest("[data-slop-ui]")
            ? null
            : hitAt(event.clientX, event.clientY, event.target);
        ui.hover(id, event.clientX, event.clientY);
      }
    });
  }
  function inspect(event: MouseEvent) {
    if (
      event.button !== 0 ||
      (event.target instanceof Element &&
        event.target.closest(
          "a,button,input,textarea,select,[contenteditable],[data-slop-ui]",
        )) ||
      getSelection()?.toString()
    )
      return;
    const id = hitAt(event.clientX, event.clientY, event.target);
    if (id) ui?.open(id);
  }
  function schedule(event?: Event) {
    if (
      !active ||
      options.mode !== "live" ||
      document.visibilityState === "hidden" ||
      (event?.target instanceof Element &&
        event.target.closest("[data-slop-ui]"))
    )
      return;
    if (event && ["scroll", "resize", "visibilitychange"].includes(event.type))
      ui?.dismissHover();
    if (ui) render();
    else paint();
    clearTimeout(debounce);
    debounce = window.setTimeout(scan, 450);
  }
  function stopWatching() {
    observer?.disconnect();
    themeObserver?.disconnect();
    themeMedia.removeEventListener("change", syncSelectionStyle);
    clearInterval(timer);
    clearTimeout(debounce);
    document.removeEventListener("scroll", schedule, true);
    removeEventListener("resize", schedule);
    document.removeEventListener("keydown", escape);
    document.removeEventListener("visibilitychange", schedule);
    document.removeEventListener("mousemove", hover);
    document.removeEventListener("click", inspect);
    cancelAnimationFrame(pointerFrame);
  }
  function hide() {
    active = false;
    epoch++;
    stopWatching();
    CSS.highlights?.delete("slop-lens-strong");
    CSS.highlights?.delete("slop-lens-selected");
    style?.remove();
    ui?.destroy();
    ui = null;
    panel = null;
    records.clear();
    announce("off");
  }
  const escape = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !ui?.collapse()) hide();
  };
  async function scan() {
    if (
      !active ||
      (options.mode === "live" && document.visibilityState === "hidden")
    )
      return;
    if (busy) {
      dirty = true;
      return;
    }
    busy = true;
    const id = epoch;
    const startURL = location.href;
    announce("scanning");
    render();
    try {
      const snap = extract({ continuous: options.mode === "live" });
      short = snap.short;
      failure = "";
      for (const unit of snap.units) {
        if (
          !active ||
          id !== epoch ||
          location.href !== startURL ||
          (options.mode === "live" && document.visibilityState === "hidden")
        )
          break;
        if (!mappedStillValid(unit)) continue;
        const fingerprint = await C.hash(
            [options.mode, unit.text].join("\u0000"),
          ),
          key = keyFor(unit);
        if (
          records.get(key)?.fingerprint === fingerprint ||
          failed.has(fingerprint)
        )
          continue;
        const hit = cache.has(fingerprint);
        try {
          const response = hit
            ? cache.get(fingerprint)!
            : await detect(unit.text, options);
          if (!active || id !== epoch) return;
          if (location.href !== startURL || !mappedStillValid(unit)) {
            dirty = true;
            continue;
          }
          const parsed = C.validateWindows(unit.text, response);
          if (response.source === "stub") source = "stub";
          if (!hit) {
            cache.set(fingerprint, response);
            if (cache.size > 100) cache.delete(cache.keys().next().value!);
          }
          if (hit || response.cacheHit) reused++;
          records.set(key, {
            unit,
            spans: parsed.spans,
            windows: parsed.windows,
            version:
              typeof response.version === "string" ? response.version : null,
            fingerprint,
          });
          checked++;
          totalWords += unit.checked;
          render();
        } catch (e) {
          failed.add(fingerprint);
          failure = errorMessage(e);
          if (
            /limit|unavailable|disconnected|connection|relay|timed out|request failed|credentials/i.test(
              errorMessage(e),
            )
          ) {
            active = false;
            stopWatching();
            break;
          }
        }
      }
    } catch (e) {
      failure = errorMessage(e);
    } finally {
      busy = false;
      if (id === epoch && panel) {
        paint();
        announce(active ? "on" : "error");
        render(active ? undefined : "Paused");
      }
      if (dirty) {
        dirty = false;
        schedule();
      }
    }
  }
  async function toggle(nextOptions: LensOptions = { mode: "fixture" }) {
    if (panel) {
      hide();
      return;
    }
    epoch++;
    active = true;
    options = nextOptions;
    source = options.mode === "live" ? "live" : "fixture";
    failure = "";
    short = 0;
    checked = 0;
    totalWords = 0;
    reused = 0;
    failed.clear();
    records.clear();
    if (!CSS.highlights || typeof Highlight === "undefined") {
      active = false;
      failure = "This Chrome version cannot draw text highlights.";
      render("Unavailable");
      announce("error");
      return;
    }
    style = document.createElement("style");
    style.dataset.slopUi = "";
    style.textContent =
      "::highlight(slop-lens-strong){background-color:rgba(210,151,39,.19);text-decoration:underline;text-decoration-color:rgba(166,108,19,.56);text-decoration-thickness:1px;text-underline-offset:4px;}::highlight(slop-lens-selected){background-color:rgba(99,102,241,.16);text-decoration:underline;text-decoration-color:rgba(99,102,241,.35);text-underline-offset:4px;}";
    document.documentElement.append(style);
    themeObserver = new MutationObserver(syncSelectionStyle);
    const themeAttributes = {
      attributes: true,
      attributeFilter: [
        "class",
        "style",
        "data-theme",
        "data-color-mode",
        "data-dark-theme",
        "data-light-theme",
      ],
    };
    themeObserver.observe(document.documentElement, themeAttributes);
    themeObserver.observe(document.body, themeAttributes);
    themeMedia.addEventListener("change", syncSelectionStyle);
    render();
    document.addEventListener("keydown", escape);
    document.addEventListener("mousemove", hover, { passive: true });
    document.addEventListener("click", inspect);
    if (options.mode === "live") {
      observer = new MutationObserver((changes) => {
        if (
          changes.some(
            (r) =>
              !(
                r.target instanceof Element ? r.target : r.target.parentElement
              )?.closest("[data-slop-ui]") &&
              ([...r.addedNodes, ...r.removedNodes].some(
                (n) => !(n instanceof Element) || !n.matches("[data-slop-ui]"),
              ) ||
                r.type === "characterData"),
          )
        )
          schedule();
      });
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      document.addEventListener("scroll", schedule, true);
      document.addEventListener("visibilitychange", schedule);
      addEventListener("resize", schedule);
      let previousURL = location.href;
      timer = window.setInterval(() => {
        if (previousURL !== location.href) {
          previousURL = location.href;
          records.clear();
          schedule();
        }
      }, 700);
    }
    await scan();
  }
  addEventListener("pagehide", hide);
  return {
    toggle,
    hide,
    get state() {
      return state;
    },
  };
}
