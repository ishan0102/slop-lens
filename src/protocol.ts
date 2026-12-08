import type { DetectionResponse, ExtensionMessage, RawWindow } from "./types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The check failed.";
}

// Types do not replace validation at the API/message boundary.
export function parseDetectionResponse(value: unknown): DetectionResponse {
  if (
    !isRecord(value) ||
    typeof value.text !== "string" ||
    !Array.isArray(value.windows) ||
    !value.windows.every(isRecord)
  ) {
    throw Error(
      "Pangram returned different text or invalid windows. No highlights drawn.",
    );
  }
  return {
    text: value.text,
    windows: value.windows as RawWindow[],
    ...(typeof value.version === "string" ? { version: value.version } : {}),
    ...(typeof value.source === "string" ? { source: value.source } : {}),
    ...(typeof value.cacheHit === "boolean"
      ? { cacheHit: value.cacheHit }
      : {}),
  };
}

export function isMessage(value: unknown): value is ExtensionMessage {
  if (!isRecord(value)) return false;
  if (value.type === "slop-detect") return typeof value.text === "string";
  if (value.type === "slop-state")
    return (
      typeof value.count === "number" &&
      Number.isFinite(value.count) &&
      typeof value.state === "string" &&
      ["off", "scanning", "on", "error"].includes(value.state)
    );
  if (value.type === "slop-toggle")
    return (
      isRecord(value.options) &&
      ["live", "fixture"].includes(String(value.options.mode)) &&
      (value.options.configId === undefined ||
        typeof value.options.configId === "string")
    );
  return false;
}
