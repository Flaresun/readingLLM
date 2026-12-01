import {
  PORT_NAME,
  PRESETS,
  type BackgroundMessage,
  type ChatMessage,
  type ChatRequest,
  type ContextEnvelope,
  type PanelMessage,
  type StreamEvent,
} from "@readingllm/shared";
import { chromeTokenStore, createAuthedFetch, AuthLostError } from "../lib/auth";
import { describeEnvelopeProblem, isContextEnvelope } from "../lib/guards";
import { getSettings } from "../lib/settings";
import { readSse } from "../lib/sse";
import { SYSTEM_PROMPT, buildUserMessage } from "./prompt";

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

type ApiFetch = (path: string, init?: RequestInit) => Promise<Response>;

/**
 * Pick how we authenticate. A dev token short-circuits the session machinery,
 * which keeps the build usable while TODO(human) #1 is unimplemented.
 */
async function makeApi(): Promise<{ api: ApiFetch; apiBase: string }> {
  const settings = await getSettings();
  const apiBase = settings.apiBase;

  if (settings.devToken) {
    const api: ApiFetch = (path, init = {}) =>
      fetch(`${apiBase}${path}`, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string> | undefined),
          Authorization: `Bearer ${settings.devToken}`,
        },
      });
    return { api, apiBase };
  }

  return {
    api: createAuthedFetch({
      store: chromeTokenStore,
      apiBase,
      onAuthLost: () => void chrome.storage.session.remove("accessToken"),
    }),
    apiBase,
  };
}

/** Ask the active tab's content script for reading context, and verify it. */
async function fetchContext(): Promise<ContextEnvelope> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) throw new Error("No active tab to read from.");

  let response: unknown;
  try {
    response = await chrome.tabs.sendMessage(tab.id, { t: "getContext" });
  } catch {
    throw new Error(
      "Can't read this tab. The content script doesn't run on browser-internal pages, " +
        "the Chrome PDF viewer (that's M2), or pages opened before the extension loaded — try a reload.",
    );
  }

  if (!response || typeof response !== "object") throw new Error("The page returned nothing.");
  const result = response as { ok?: boolean; reason?: string; envelope?: unknown };
  if (!result.ok) throw new Error(result.reason ?? "Extraction failed.");

  // Never trust a value that crossed a process boundary on a type annotation.
  if (!isContextEnvelope(result.envelope)) {
    throw new Error(
      `This page's reader returned an unexpected shape (${describeEnvelopeProblem(
        result.envelope,
      )}). Reloading the page usually fixes it.`,
    );
  }
  return result.envelope;
}

/** Find this book's thread, or start one. D1 is the source of truth. */
async function getOrCreateThread(api: ApiFetch, envelope: ContextEnvelope): Promise<string | null> {
  const listed = await api("/v1/threads");
  if (!listed.ok) return null;
  const { threads } = (await listed.json()) as { threads: { id: string; book_id: string }[] };
  const existing = threads.find((t) => t.book_id === envelope.bookId);
  if (existing) return existing.id;

  const created = await api("/v1/threads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bookId: envelope.bookId,
      bookTitle: envelope.bookTitle,
      surface: envelope.surface,
    }),
  });
  if (!created.ok) return null;
  const { thread } = (await created.json()) as { thread: { id: string } };
  return thread.id;
}

/**
 * Conversation history comes from the server, not from a worker-memory array.
 * The worker is evicted after ~30s idle; anything held in a closure dies with
 * it, which used to make every follow-up question context-free.
 */
async function loadHistory(api: ApiFetch, threadId: string): Promise<ChatMessage[]> {
  const res = await api(`/v1/threads/${threadId}`);
  if (!res.ok) return [];
  const { messages } = (await res.json()) as {
    messages: { role: "user" | "assistant"; content: string }[];
  };
  return messages.map((m) => ({ role: m.role, content: m.content }));
}

async function persistMessage(
  api: ApiFetch,
  threadId: string,
  message: { role: "user" | "assistant"; content: string; model?: string },
): Promise<void> {
  await api(`/v1/threads/${threadId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message),
  }).catch(() => undefined); // persistence must never break the answer
}

/**
 * One question -> one streamed answer.
 *
 * M4 wraps this in the agent loop: when the response carries `tool_call`
 * events, execute them locally, append results, and call again — up to the
 * preset's `maxToolIterations`.
 */
async function ask(
  message: Extract<PanelMessage, { t: "ask" }>,
  emit: (event: BackgroundMessage) => void,
  signal: AbortSignal,
): Promise<void> {
  const settings = await getSettings();
  const { api } = await makeApi();
  const preset = PRESETS[message.preset];

  emit({ t: "status", message: "Reading the page…" });
  const envelope = await fetchContext();
  emit({ t: "context", envelope });

  const threadId = await getOrCreateThread(api, envelope);
  const history = threadId ? await loadHistory(api, threadId) : [];

  const userMessage = buildUserMessage(message.question, envelope);
  const request: ChatRequest = {
    // Precedence: explicit per-ask model > the user's standing override > preset.
    model: message.model ?? (settings.modelOverride || preset.defaultModel),
    system: SYSTEM_PROMPT,
    messages: [...history, { role: "user", content: userMessage }],
    maxTokens: preset.maxTokens,
    effort: preset.effort,
  };

  emit({ t: "status", message: "Thinking…" });

  const response = await api("/v1/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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

  if (threadId) {
    // Store the user's actual question, not the context-stuffed prompt: the
    // envelope is rebuilt fresh every turn and would bloat the thread.
    await persistMessage(api, threadId, { role: "user", content: message.question });
    if (answer) {
      await persistMessage(api, threadId, {
        role: "assistant",
        content: answer,
        model: request.model,
      });
    }
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;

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

    void ask(message, emit, controller.signal)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const authLost = err instanceof AuthLostError;
        emit({
          t: "error",
          code: authLost ? "auth_lost" : "extension_error",
          message: err instanceof Error ? err.message : "Something went wrong.",
          retryable: !authLost,
        });
        emit({ t: "done", stopReason: "error" });
      })
      .finally(() => {
        if (inFlight === controller) inFlight = null;
      });
  });

  port.onDisconnect.addListener(() => inFlight?.abort());
});
