import { defineConfig } from "wxt";

export default defineConfig({
  imports: false,
  webExt: { disabled: true },
  manifest: {
    name: "Slop Lens",
    version: "0.1.0",
    description:
      "Click to scan text as you read and scroll. Click again to clear the highlights.",
    permissions: ["activeTab", "scripting", "storage"],
    action: {
      default_title: "Slop Lens · turn scanning on / off",
      default_icon: {
        16: "icons/16.png",
        32: "icons/32.png",
        48: "icons/48.png",
        128: "icons/128.png",
      },
    },
    icons: {
      16: "icons/16.png",
      32: "icons/32.png",
      48: "icons/48.png",
      128: "icons/128.png",
    },
    content_security_policy: {
      extension_pages:
        "default-src 'self'; script-src 'self'; object-src 'none'; connect-src http://127.0.0.1:18765",
    },
  },
});
