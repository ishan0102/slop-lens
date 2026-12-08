import { defineBackground } from "wxt/utils/define-background";
import * as core from "../src/core";
import {
  isRecord,
  isMessage,
  parseDetectionResponse,
  errorMessage,
} from "../src/protocol";

export default defineBackground(() => {
  const RELAY = "http://127.0.0.1:18765";
  chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  const grantKey = (id: number) => "active:" + id;
  async function request(
    path: string,
    body: unknown,
    token?: string,
  ): Promise<unknown> {
    const response = await fetch(RELAY + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(65000),
    });
    const data: unknown = await response.json();
    if (!response.ok)
      throw Error(
        isRecord(data) && typeof data.error === "string"
          ? data.error
          : "Local connection refused.",
      );
    return data;
  }
  async function connect() {
    // The relay only pairs with this installed extension's exact Origin.
    const connection = await request("/connect", {});
    if (
      !isRecord(connection) ||
      typeof connection.token !== "string" ||
      !connection.token
    )
      throw Error("Pangram connection is unavailable.");
    return connection.token;
  }
  chrome.action.onClicked.addListener(async (tab) => {
    if (!tab.id) return;
    try {
      const url = core.scanURL(tab.url);
      if (!url) throw Error("Unsupported page.");
      const [page] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => document.contentType === "application/pdf",
      });
      if (page?.result) throw Error("PDFs are not supported.");
      // Only a real toolbar gesture grants a page permission to request a scan.
      const injected = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["scan.js"],
      });
      const documentId = injected[0]?.documentId;
      if (!documentId) throw Error("Page injection failed.");
      if (url)
        await chrome.storage.session.set({
          [grantKey(tab.id)]: {
            origin: new URL(url).origin,
            documentId,
          },
        });
      else await chrome.storage.session.remove(grantKey(tab.id));
      await chrome.tabs.sendMessage(tab.id, {
        type: "slop-toggle",
        options: { mode: "live", configId: "pangram-4.1-scroll" },
      });
    } catch {
      await chrome.action
        .setBadgeText({ tabId: tab.id, text: "!" })
        .catch(() => {});
      await chrome.action
        .setTitle({
          tabId: tab.id,
          title:
            "Slop Lens works on web pages. Open an article, email or feed.",
        })
        .catch(() => {});
    }
  });
  chrome.tabs.onRemoved.addListener((id) => {
    chrome.storage.session.remove(grantKey(id));
  });
  chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
    if (!isMessage(message)) return;
    const tabId = sender.tab?.id;
    if (
      sender.id !== chrome.runtime.id ||
      tabId === undefined ||
      !sender.tab ||
      sender.frameId !== 0
    )
      return;
    if (message.type === "slop-state") {
      if (message.state === "off")
        chrome.storage.session.get(grantKey(tabId)).then((items) => {
          const grant = items[grantKey(tabId)];
          if (isRecord(grant) && grant.documentId === sender.documentId)
            return chrome.storage.session.remove(grantKey(tabId));
        });
      chrome.action
        .setBadgeText({
          tabId: tabId,
          text:
            message.state === "on"
              ? String(message.count)
              : message.state === "scanning"
                ? "…"
                : message.state === "error"
                  ? "!"
                  : "",
        })
        .catch(() => {});
      chrome.action
        .setBadgeBackgroundColor({ tabId: tabId, color: "#4F46E5" })
        .catch(() => {});
      chrome.action
        .setTitle({
          tabId: tabId,
          title:
            message.state === "on"
              ? "Slop Lens · turn scanning off"
              : "Slop Lens · check text with Pangram",
        })
        .catch(() => {});
      return;
    }
    if (message.type === "slop-detect") {
      (async () => {
        const url = core.scanURL(sender.tab?.url),
          items = await chrome.storage.session.get(grantKey(tabId)),
          grant = items[grantKey(tabId)];
        if (
          !url ||
          !isRecord(grant) ||
          grant.origin !== new URL(url).origin ||
          grant.documentId !== sender.documentId
        )
          throw Error("Click Slop Lens on a page to check its text.");
        if (
          typeof message.text !== "string" ||
          message.text.length > 30000 ||
          core.words(message.text) > 1000 ||
          core.words(message.text) < 50
        )
          throw Error("Pangram needs 50–1,000 words per passage.");
        const token = await connect();
        // The click is consent to scan this page. Its URL stays on localhost.
        await request("/authorize", { url, consent: true }, token);
        return parseDetectionResponse(
          await request(
            "/scan",
            { text: message.text, pageId: await core.hash(url), consent: true },
            token,
          ),
        );
      })().then(reply, (e) =>
        reply({
          error:
            errorMessage(e) === "Failed to fetch"
              ? "Local helper is offline. Start it, then click again."
              : errorMessage(e),
        }),
      );
      return true;
    }
  });
});
