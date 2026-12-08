import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { createLens } from "../src/lens";
import { isMessage, isRecord, parseDetectionResponse } from "../src/protocol";
import type { ExtensionMessage } from "../src/types";

type Listener = Parameters<typeof chrome.runtime.onMessage.addListener>[0];
declare global {
  var __slopController: ReturnType<typeof createLens> | undefined;
  var __slopBuild: string | undefined;
  var __slopListener: Listener | undefined;
}

export default defineUnlistedScript(() => {
  const build = "typescript-20261208";
  if (globalThis.__slopBuild === build && globalThis.__slopController) return;
  globalThis.__slopController?.hide();
  if (globalThis.__slopListener)
    chrome.runtime.onMessage.removeListener(globalThis.__slopListener);
  document.getElementById("slop-lens-panel")?.remove();
  document
    .querySelectorAll("style[data-slop-ui]")
    .forEach((style) => style.remove());
  CSS.highlights?.delete("slop-lens-strong");
  CSS.highlights?.delete("slop-lens-selected");
  globalThis.__slopBuild = build;

  const controller = createLens({
    detect: async (text) => {
      const request = { type: "slop-detect", text } satisfies ExtensionMessage;
      const response: unknown = await chrome.runtime.sendMessage(request);
      if (isRecord(response) && typeof response.error === "string")
        throw Error(response.error);
      return parseDetectionResponse(response);
    },
    onState: (state, count) => {
      const message = {
        type: "slop-state",
        state,
        count,
      } satisfies ExtensionMessage;
      void chrome.runtime.sendMessage(message).catch(() => {});
    },
  });
  globalThis.__slopController = controller;
  const listener: Listener = (message: unknown, _sender, reply) => {
    if (!isMessage(message) || message.type !== "slop-toggle") return;
    void controller.toggle(message.options);
    reply({ accepted: true });
  };
  globalThis.__slopListener = listener;
  chrome.runtime.onMessage.addListener(listener);
});
