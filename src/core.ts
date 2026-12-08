import { parseDetectionResponse } from "./protocol";
import type {
  RawWindow,
  Span,
  ValidatedResult,
  ValidatedWindow,
  Classification,
  Confidence,
} from "./types";
export const words = (text: string) => (text.match(/\S+/gu) || []).length;
export const normalize = (text: string) =>
  text
    .replace(/[\uFE0E\uFE0F\u2060]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
// Owner-authorized reading pages, including email/private apps and localhost.
// Browser-internal schemes and credential-bearing URLs cannot be scanned.
export function scanURL(raw: string | undefined) {
  try {
    if (!raw) return null;
    const u = new URL(raw);
    if (
      !["http:", "https:"].includes(u.protocol) ||
      u.username ||
      u.password ||
      !u.hostname
    )
      return null;
    u.search = "";
    return u.href;
  } catch {
    return null;
  }
}
export async function hash(text: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export function strongWindow(w: RawWindow) {
  if (w.label !== "AI-Generated") return false;
  if (Object.hasOwn(w, "class_probabilities")) {
    const p = w.class_probabilities;
    return (
      Array.isArray(p) &&
      p.length === 3 &&
      p.every(
        (x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1,
      ) &&
      Math.abs(p.reduce((a, b) => a + b, 0) - 1) <= 0.01 &&
      p[2] >= 0.9
    );
  }
  return w.confidence === "High"; // Legacy REST schema only. Never use assistance score as confidence.
}
// Offsets are accepted only when all returned window texts match exactly.
// Try conventional UTF-16/code-point indexing with exclusive ends;
// never search for a nearby phrase or guess after server normalization.
export function validateWindows(
  original: string,
  input: unknown,
): ValidatedResult {
  const response = parseDetectionResponse(input);
  if (
    typeof response.text !== "string" ||
    normalize(response.text) !== normalize(original) ||
    !Array.isArray(response.windows) ||
    response.windows.length > 1000
  )
    throw Error(
      "Pangram returned different text or invalid windows. No highlights drawn.",
    );
  const text = response.text;
  const cp = [0];
  for (const char of text) cp.push(cp.at(-1)! + char.length);
  const candidates: Span[][] = [];
  for (const units of ["utf16", "codepoint"]) {
    const mapped: Span[] = [];
    let valid = true;
    for (const w of response.windows) {
      if (
        typeof w.start_index !== "number" ||
        typeof w.end_index !== "number" ||
        !Number.isSafeInteger(w.start_index) ||
        !Number.isSafeInteger(w.end_index) ||
        w.start_index < 0 ||
        typeof w.text !== "string" ||
        !w.text.length
      ) {
        valid = false;
        break;
      }
      const a = w.start_index,
        b = w.end_index;
      const start = units === "utf16" ? a : cp[a],
        end = units === "utf16" ? b : cp[b];
      if (
        start === undefined ||
        end === undefined ||
        end <= start ||
        end > text.length ||
        text.slice(start, end) !== w.text
      ) {
        valid = false;
        break;
      }
      mapped.push({ start, end, strong: strongWindow(w) });
    }
    if (valid) candidates.push(mapped);
  }
  const unique = [
    ...new Map(candidates.map((c) => [JSON.stringify(c), c])).values(),
  ];
  if (unique.length !== 1)
    throw Error("Window offsets could not be verified. No highlights drawn.");
  const all = unique[0]!;
  for (let i = 1; i < all.length; i++)
    if (all[i]!.start < all[i - 1]!.end)
      throw Error("Overlapping or unordered windows. No highlights drawn.");
  // The current API may normalize whitespace. Validate returned slices first,
  // then align only whitespace, emoji presentation selectors (FE0E/FE0F),
  // and the invisible word joiner (2060) stripped by the live API.
  // All other changed characters abstain. Original DOM text is never altered.
  let mapped = all;
  if (text !== original) {
    const canonical = (t: string) => {
      let value = "",
        map: { start: number; end: number }[] = [];
      for (let i = 0; i < t.length; i++) {
        if (/[\uFE0E\uFE0F\u2060]/u.test(t[i]!)) {
          if (map.length) map.at(-1)!.end = i + 1;
          continue;
        }
        if (/\s/u.test(t[i]!)) {
          if (!value) continue;
          if (value.endsWith(" ")) {
            map.at(-1)!.end = i + 1;
          } else {
            value += " ";
            map.push({ start: i, end: i + 1 });
          }
        } else {
          value += t[i];
          map.push({ start: i, end: i + 1 });
        }
      }
      if (value.endsWith(" ")) {
        value = value.slice(0, -1);
        map.pop();
      }
      return { value, map };
    };
    const a = canonical(text),
      b = canonical(original);
    mapped = all.map((w) => {
      let indices = [];
      for (let i = 0; i < a.map.length; i++)
        if (a.map[i]!.end > w.start && a.map[i]!.start < w.end) indices.push(i);
      while (indices.length && a.value[indices[0]!] === " ") indices.shift();
      while (indices.length && a.value[indices.at(-1)!] === " ") indices.pop();
      if (!indices.length)
        throw Error("Empty normalized window. No highlights drawn.");
      const start = b.map[indices[0]!]!.start,
        end = b.map[indices.at(-1)!]!.end;
      if (
        normalize(text.slice(w.start, w.end)) !==
        normalize(original.slice(start, end))
      )
        throw Error(
          "Normalized window could not be mapped. No highlights drawn.",
        );
      return { ...w, start, end };
    });
  }
  const windows = mapped.map((span, i): ValidatedWindow => {
    const w = response.windows[i]!,
      p = w.class_probabilities;
    const valid =
      Array.isArray(p) &&
      p.length === 3 &&
      p.every(
        (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1,
      ) &&
      Math.abs(p.reduce((a, b) => a + b, 0) - 1) <= 0.01;
    return {
      ...span,
      text: original.slice(span.start, span.end),
      label:
        typeof w.label === "string" &&
        ["AI-Generated", "AI-Assisted", "Human"].includes(w.label)
          ? (w.label as Classification)
          : w.label === "Human Written"
            ? "Human"
            : "Unclassified",
      probabilities: valid ? ([...p] as [number, number, number]) : null,
      confidence:
        typeof w.confidence === "string" &&
        ["High", "Medium", "Low"].includes(w.confidence)
          ? (w.confidence as Confidence)
          : null,
    };
  });
  return {
    spans: mapped.filter((w) => w.strong),
    windows,
    uncertain: mapped.filter((w) => !w.strong).length,
    normalizedPresentation: text !== original,
  };
}
