import type { ChatRequest, ModelInfo, StreamEvent } from "@readingllm/shared";
import { streamAnthropic } from "./anthropic";

export interface ProviderKeys {
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
}

export class ProviderError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly retryable = false,
  ) {
    super(message);
  }
}

/**
 * Check we hold a key for this model's provider.
 *
 * Call this BEFORE streaming starts. Once `streamSSE` writes its headers the
 * response is committed to `200 OK` + `text/event-stream`, and a real HTTP
 * status is no longer available — the failure could only be reported in-band.
 */
export function assertProviderKey(model: ModelInfo, keys: ProviderKeys): void {
  const key = {
    anthropic: keys.ANTHROPIC_API_KEY,
    openai: keys.OPENAI_API_KEY,
    google: keys.GOOGLE_API_KEY,
  }[model.provider];

  if (!key) {
    throw new ProviderError(
      "missing_key",
      `No API key configured for provider "${model.provider}".`,
      500,
    );
  }
}

/** Dispatch to the provider that serves this model, normalizing the stream. */
export function streamForModel(
  model: ModelInfo,
  req: ChatRequest,
  keys: ProviderKeys,
  signal: AbortSignal,
): AsyncGenerator<StreamEvent> {
  switch (model.provider) {
    case "anthropic": {
      if (!keys.ANTHROPIC_API_KEY) {
        throw new ProviderError("missing_key", "ANTHROPIC_API_KEY is not configured.", 500);
      }
      return streamAnthropic(keys.ANTHROPIC_API_KEY, model, req, signal);
    }
    // M1: OpenAI (`choices[].delta`, tool_calls reassembled by index) and
    // Google (chunked JSON from streamGenerateContent) land here.
    case "openai":
    case "google":
      throw new ProviderError(
        "provider_not_implemented",
        `Provider "${model.provider}" is not wired up yet.`,
        501,
      );
  }

  throw new ProviderError("unknown_provider", `No provider serves "${model.id}".`, 500);
}
