import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "readingLLM",
  description: "Ask questions about whatever you are reading, without leaving the page.",
  version: "0.0.1",
  minimum_chrome_version: "116",

  action: { default_title: "Ask about this page" },
  side_panel: { default_path: "src/sidepanel/index.html" },

  background: { service_worker: "src/background/index.ts", type: "module" },

  // M5 replaces this static registration with on-demand
  // `chrome.scripting.registerContentScripts` after a per-site permission
  // grant, so installing the extension stops asking for every website.
  content_scripts: [
    {
      matches: ["http://*/*", "https://*/*"],
      js: ["src/content/index.ts"],
      run_at: "document_idle",
      all_frames: false,
    },
  ],

  permissions: [
    "storage",
    "sidePanel",
    "offscreen",
    "identity",
    "alarms",
    "scripting",
    "activeTab",
    "tabs",
    "unlimitedStorage",
  ],

  // Only our own API. Page access comes from the content script above.
  host_permissions: ["http://localhost:8787/*"],
  optional_host_permissions: ["http://*/*", "https://*/*"],

  icons: { "16": "icons/16.png", "48": "icons/48.png", "128": "icons/128.png" },

  // `wasm-unsafe-eval` is required by transformers.js (MiniLM) in M3.
  content_security_policy: {
    extension_pages:
      "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src 'self' http://localhost:8787 https://*.workers.dev",
  },
});
