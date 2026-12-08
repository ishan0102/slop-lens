import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { isRecord } from "../src/protocol";

const root = path.resolve(import.meta.dirname, "..");
const built = path.join(root, ".output/chrome-mv3");
const installed = path.join(root, "extension");
const manifest: unknown = JSON.parse(
  fs.readFileSync(path.join(built, "manifest.json"), "utf8"),
);
assert(isRecord(manifest), "Build the extension first.");
assert.equal(manifest.version, "0.1.0");
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "storage"]);
assert(
  !manifest.host_permissions && !manifest.content_scripts,
  "Keep toolbar-only page access.",
);
if (fs.existsSync(installed)) {
  const current: unknown = JSON.parse(
    fs.readFileSync(path.join(installed, "manifest.json"), "utf8"),
  );
  assert(
    isRecord(current) && current.key === manifest.key,
    "Preserve the installed extension identity.",
  );
}

// A complete build replaces the installed folder; temporary copies are removed.
const stage = fs.mkdtempSync(path.join(root, ".install-"));
const next = path.join(stage, "next");
const previous = path.join(stage, "previous");
try {
  fs.cpSync(built, next, { recursive: true });
  if (fs.existsSync(installed)) fs.renameSync(installed, previous);
  try {
    fs.renameSync(next, installed);
  } catch (error) {
    if (fs.existsSync(previous)) fs.renameSync(previous, installed);
    throw error;
  }
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
console.log("Updated extension/. Reload Slop Lens in chrome://extensions.");
