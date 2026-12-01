import { defineManifest } from "@crxjs/vite-plugin";

/**
 * Pinning `key` fixes the extension ID across reloads and reinstalls
 * (ddidgpmadckbfgegpcheloehoeckgcah). Google's OAuth client is bound to that
 * ID, so without this, sign-in breaks every time the extension is reloaded.
 * The matching private key is ../../key.pem — git-ignored, needed only to pack
 * a .crx.
 */
const PUBLIC_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAotvqi9mM+V+hmrddUHYwQAF6jYMqxCtBCfzYlTGyIStcz14HctPHemZ/gnW/8+Kc4e0v+jfSOGqd+f14mv33PAQ9WxpcbBeOkaARH+5w6XCDafL9nvN/NJKCazeXfqKFnRJuPjxRyL+WdLMkj1zdXeb415X9yuSvTl4MFTUhkHvC9c7WgDBjSKgWmcG1N3MWRDugSyaD4F0eLXSYbqfao3az6CXTnulQyF4br4OiF6/BIS3s3g3C9W9P4HiXC6+oBs01+OM8igCfdI+MfWI1hznmxy0jMreyA3z4lBtad3T4PuFooU96WLGTC5R7kqENO+tAkXPNo0n6Qyhb//rxrwIDAQAB";

/** Chrome-Extension OAuth client from Google Cloud Console. */
const GOOGLE_CLIENT_ID = "REPLACE_ME.apps.googleusercontent.com";

export default defineManifest({
  manifest_version: 3,
  key: PUBLIC_KEY,
  name: "readingLLM",
  description: "Ask questions about whatever you are reading, without leaving the page.",
  version: "0.0.1",
  minimum_chrome_version: "116",

  action: { default_title: "Ask about this page" },
  side_panel: { default_path: "src/sidepanel/index.html" },

  background: { service_worker: "src/background/index.ts", type: "module" },

  oauth2: {
    client_id: GOOGLE_CLIENT_ID,
    scopes: ["openid", "email", "profile"],
  },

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
