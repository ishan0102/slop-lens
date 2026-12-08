import { test, expect } from "bun:test";
import { isMessage, parseDetectionResponse } from "../src/protocol";

test("malformed API payloads fail before creating highlights", () => {
  for (const response of [
    null,
    {},
    { text: 12, windows: [] },
    { text: "sample", windows: [null] },
    { text: "sample", windows: ["window"] },
  ]) {
    expect(() => parseDetectionResponse(response)).toThrow();
  }
});

test("message boundary rejects invalid state, options, and text", () => {
  for (const message of [
    null,
    { type: "slop-state", state: "on", count: NaN },
    { type: "slop-toggle", options: { mode: "unknown" } },
    { type: "slop-detect", text: { body: "sample" } },
  ]) {
    expect(isMessage(message)).toBe(false);
  }
  expect(isMessage({ type: "slop-detect", text: "sample" })).toBe(true);
  expect(isMessage({ type: "slop-toggle", options: { mode: "live" } })).toBe(
    true,
  );
});
