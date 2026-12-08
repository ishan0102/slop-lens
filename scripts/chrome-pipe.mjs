import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
export async function chromePipe(profile, { visible = false } = {}) {
  const temporary = profile === undefined;
  profile ??= fs.mkdtempSync(path.join(os.tmpdir(), "slop-lens-chrome-"));
  fs.mkdirSync(profile, { recursive: true });
  const log = fs.openSync(path.join(profile, "chrome-test.log"), "a");
  const child = spawn(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    [
      ...(visible ? [] : ["--headless=new"]),
      "--user-data-dir=" + profile,
      "--remote-debugging-pipe",
      "--enable-unsafe-extension-debugging",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--disable-default-apps",
      "--window-size=1250,980",
      "about:blank",
    ],
    { stdio: ["ignore", log, log, "pipe", "pipe"] },
  );
  let seq = 0,
    buffer = "",
    pending = new Map(),
    listeners = [];
  child.stdio[4].on("data", (chunk) => {
    buffer += chunk.toString();
    let index;
    while ((index = buffer.indexOf("\0")) !== -1) {
      const raw = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (!raw) continue;
      let message = JSON.parse(raw);
      if (message.id) {
        const p = pending.get(message.id);
        if (p) {
          clearTimeout(p.timer);
          pending.delete(message.id);
          message.error
            ? p.reject(Error(JSON.stringify(message.error)))
            : p.resolve(message.result);
        }
      } else for (const listener of listeners) listener(message);
    }
  });
  const call = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error("CDP timeout: " + method));
      }, 20000);
      pending.set(id, { resolve, reject, timer });
      child.stdio[3].write(
        JSON.stringify({
          id,
          method,
          params,
          ...(sessionId ? { sessionId } : {}),
        }) + "\0",
      );
    });
  const exited = new Promise((resolve) => child.once("exit", resolve));
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    fs.closeSync(log);
    if (temporary) fs.rmSync(profile, { recursive: true, force: true });
  };
  child.on("exit", () => {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(Error("Chrome exited"));
    }
    pending.clear();
    cleanup();
  });
  child.on("error", (error) => {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    pending.clear();
    cleanup();
  });
  let closing;
  const close = () =>
    (closing ??= (async () => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null)
        return;
      const timer = setTimeout(() => child.kill("SIGTERM"), 3000);
      try {
        await call("Browser.close").catch(() => {});
        await exited;
      } finally {
        clearTimeout(timer);
      }
    })());
  try {
    await call("Browser.getVersion");
  } catch (error) {
    await close();
    throw error;
  }
  return { call, on: (fn) => listeners.push(fn), child, profile, close };
}
export const pause = (ms) => new Promise((r) => setTimeout(r, ms));
export async function evaluate(cdp, session, expression) {
  const r = await cdp.call(
    "Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true },
    session,
  );
  if (r.exceptionDetails)
    throw Error(
      r.exceptionDetails.text +
        ": " +
        r.exceptionDetails.exception?.description,
    );
  return r.result.value;
}
export async function loadFreshExtension(cdp, extensionPath) {
  const { extensions } = await cdp.call("Extensions.getExtensions");
  for (const ext of extensions)
    if (ext.path === extensionPath)
      await cdp.call("Extensions.uninstall", { id: ext.id });
  const result = await cdp.call("Extensions.loadUnpacked", {
    path: extensionPath,
  });
  await pause(300);
  return result;
}
