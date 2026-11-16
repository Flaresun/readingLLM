import type { ContentRequest, ContentResponse } from "@readingllm/shared";
import { pickAdapter } from "./adapters/registry";

/**
 * The content script's only job in M0: answer the background worker's request
 * for reading context. It never talks to the network — a page-context fetch
 * would be subject to the host page's CSP and would expose our token to the
 * page's own scripts.
 */
chrome.runtime.onMessage.addListener(
  (message: ContentRequest, _sender, respond: (r: ContentResponse) => void) => {
    if (message?.t !== "getContext") return false;

    (async () => {
      try {
        const selection = window.getSelection()?.toString().trim() || undefined;
        const envelope = await pickAdapter().getEnvelope(selection);
        respond({ ok: true, envelope });
      } catch (err) {
        respond({ ok: false, reason: err instanceof Error ? err.message : "extraction failed" });
      }
    })();

    return true; // keep the channel open for the async respond
  },
);
