/**
 * Wire protocol shared by the extension and the proxy.
 *
 * Deliberately provider-neutral: the proxy normalizes Anthropic/OpenAI/Google
 * into these shapes so the extension never learns which provider answered.
 */

// ---------------------------------------------------------------------------
// Reading surfaces
// ---------------------------------------------------------------------------

/** Stable address of a passage within a book. */
export interface Locator {
  bookId: string;
  /** URL path for web surfaces, page range for PDFs. */
  chapterId: string;
  chapterTitle?: string;
  charStart: number;
  charEnd: number;
  /** Monotonic reading order. Powers the spoiler cap. */
  ordinal: number;
}

export interface Chapter {
  chapterId: string;
  title: string;
  ordinal: number;
  url?: string;
}

/** Everything the agent gets for free, before any tool call. */
export interface ContextEnvelope {
  bookId: string;
  bookTitle: string;
  /** Adapter id that produced this, e.g. "generic-article". */
  surface: string;
  selection?: string;
  visibleText: string;
  locator: Locator;
  /** Human-readable summary of what the agent *could* fetch. */
  inventory: string;
}

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

export type Provider = "anthropic" | "openai" | "google";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * How a model accepts extended thinking. Current frontier models take
 * `{type:"adaptive"}`; Haiku 4.5 and older still take `{budget_tokens}` and
 * reject adaptive outright.
 */
export type ThinkingMode = "adaptive" | "budget" | "none";

export interface ModelInfo {
  id: string;
  provider: Provider;
  displayName: string;
  contextWindow: number;
  vision: boolean;
  thinkingMode: ThinkingMode;
  /** `output_config.effort` errors on models that don't support it. */
  supportsEffort: boolean;
  /** USD per million tokens. */
  inputPricePerMTok: number;
  outputPricePerMTok: number;
  enabled: boolean;
}

export type PresetId = "quick" | "deep" | "research" | "vision";

export interface Preset {
  id: PresetId;
  label: string;
  description: string;
  defaultModel: string;
  effort: Effort;
  maxTokens: number;
  /** Agent-loop iteration cap (M4). */
  maxToolIterations: number;
}

/**
 * Presets never downgrade the model to save money — they turn `effort` down
 * instead, which is the cost lever that doesn't cost you capability.
 * The model behind any preset is user-overridable.
 */
export const PRESETS: Record<PresetId, Preset> = {
  quick: {
    id: "quick",
    label: "Quick lookup",
    description: "Definitions, who-is-this, one-liners",
    defaultModel: "claude-opus-5",
    effort: "low",
    maxTokens: 4000,
    maxToolIterations: 1,
  },
  deep: {
    id: "deep",
    label: "Explain deeply",
    description: "Proofs, arguments, derivations",
    defaultModel: "claude-opus-5",
    effort: "high",
    maxTokens: 16000,
    maxToolIterations: 3,
  },
  research: {
    id: "research",
    label: "Research the book",
    description: "Multi-chapter synthesis",
    defaultModel: "claude-opus-5",
    effort: "xhigh",
    maxTokens: 32000,
    maxToolIterations: 6,
  },
  vision: {
    id: "vision",
    label: "Look at this",
    description: "Figures, equations, scans",
    defaultModel: "claude-opus-5",
    effort: "medium",
    maxTokens: 8000,
    maxToolIterations: 2,
  },
};

// ---------------------------------------------------------------------------
// Proxy request / response
// ---------------------------------------------------------------------------

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  model: string;
  system?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  effort?: Effort;
}

/** One normalized event shape for every provider. */
export type StreamEvent =
  | { t: "delta"; text: string }
  /** Summarized reasoning. Shown as a transient "thinking" line, never stored. */
  | { t: "thinking"; text: string }
  | { t: "tool_call"; id: string; name: string; args: unknown }
  | { t: "usage"; inTokens: number; outTokens: number; costMicros: number }
  | { t: "done"; stopReason: string }
  | { t: "error"; code: string; message: string; retryable: boolean };

// ---------------------------------------------------------------------------
// Extension-internal messaging
// ---------------------------------------------------------------------------

/** Side panel -> background, over a long-lived port. */
export type PanelMessage =
  | { t: "ask"; question: string; preset: PresetId; model?: string }
  | { t: "cancel" };

/** Background -> side panel, over the same port. */
export type BackgroundMessage =
  | StreamEvent
  | { t: "context"; envelope: ContextEnvelope }
  | { t: "status"; message: string };

/** Background -> content script, one-shot. */
export type ContentRequest = { t: "getContext" };

export type ContentResponse =
  | { ok: true; envelope: ContextEnvelope }
  | { ok: false; reason: string };

export const PORT_NAME = "readingllm-panel";
