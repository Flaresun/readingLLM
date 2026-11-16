import {
  PORT_NAME,
  PRESETS,
  type BackgroundMessage,
  type ChatMessage,
  type ChatRequest,
  type ContentResponse,
  type ContextEnvelope,
  type PanelMessage,
  type StreamEvent,
} from "@readingllm/shared";
import { getSettings } from "../lib/settings";
import { readSse } from "../lib/sse";
import { SYSTEM_PROMPT, buildUserMessage } from "./prompt";

chrome.runtime.onInstalled.addListener(() => {
  // Clicking the toolbar icon opens the side panel.
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

/** Ask the active tab's content script for reading context. */
async function fetchContext(): Promise<ContextEnvelope> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) throw new Error("No active tab to read from.");

  let response: ContentResponse;
  try {
    response = await chrome.tabs.sendMessage(tab.id, { t: "getContext" });
  } catch {
    throw new Error(
      "Can't read this tab. The content script doesn't run on browser-internal pages, " +
        "the Chrome PDF viewer (that's M2), or pages opened before the extension loaded — try a reload.",
    );
  }

  if (!response?.ok) throw new Error(response?.reason ?? "Extraction failed.");
  return response.envelope;
}

/**
 * One question -> one streamed answer.
 *
 * M4 wraps this in the agent loop: when the response carries `tool_call`
 * events, execute them locally, append the results, and call again — up to the
 * preset's `maxToolIterations`.
 */
async function ask(
  message: Extract<PanelMessage, { t: "ask" }>,
  history: ChatMessage[],
  emit: (event: BackgroundMessage) => void,
  signal: AbortSignal,
): Promise<void> {
  const settings = await getSettings();
  const preset = PRESETS[message.preset];

  emit({ t: "status", message: "Reading the page…" });
  const envelope = await fetchContext();
  emit({ t: "context", envelope });

  const userMessage = buildUserMessage(message.question, envelope);
  const request: ChatRequest = {
    model: message.model ?? settings.model ?? preset.defaultModel,
    system: SYSTEM_PROMPT,
    messages: [...history, { role: "user", content: userMessage }],
    maxTokens: preset.maxTokens,
    effort: preset.effort,
  };

  emit({ t: "status", message: "Thinking…" });

  const response = await fetch(`${settings.apiBase}/v1/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(settings.devToken ? { Authorization: `Bearer ${settings.devToken}` } : {}),
    },
    body: JSON.stringify(request),
    signal,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Proxy returned ${response.status}. ${detail.slice(0, 300)}`);
  }

  let answer = "";
  for await (const event of readSse<StreamEvent>(response)) {
    if (event.t === "delta") answer += event.text;
    emit(event);
  }

  // M1 persists the thread to D1; for now history lives on the port.
  history.push({ role: "user", content: userMessage });
  if (answer) history.push({ role: "assistant", content: answer });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;

  const history: ChatMessage[] = [];
  let inFlight: AbortController | null = null;

  const emit = (event: BackgroundMessage) => {
    try {
      port.postMessage(event);
    } catch {
      // Panel closed mid-stream; the abort below handles cleanup.
    }
  };

  port.onMessage.addListener((message: PanelMessage) => {
    if (message.t === "cancel") {
      inFlight?.abort();
      return;
    }
    if (message.t !== "ask") return;

    inFlight?.abort();
    const controller = new AbortController();
    inFlight = controller;

    void ask(message, history, emit, controller.signal)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        emit({
          t: "error",
          code: "extension_error",
          message: err instanceof Error ? err.message : "Something went wrong.",
          retryable: true,
        });
        emit({ t: "done", stopReason: "error" });
      })
      .finally(() => {
        if (inFlight === controller) inFlight = null;
      });
  });

  port.onDisconnect.addListener(() => inFlight?.abort());
});
