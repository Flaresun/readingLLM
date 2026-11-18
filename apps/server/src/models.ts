import type { ModelInfo } from "@readingllm/shared";

/**
 * Server-side registry so models can be added or disabled without shipping an
 * extension update. Prices are USD per million tokens (Anthropic first-party).
 */
export const MODELS: ModelInfo[] = [
  {
    id: "claude-opus-5",
    provider: "anthropic",
    thinkingMode: "adaptive",
    supportsEffort: true,
    displayName: "Claude Opus 5",
    contextWindow: 1_000_000,
    vision: true,
    inputPricePerMTok: 5,
    outputPricePerMTok: 25,
    enabled: true,
  },
  {
    id: "claude-sonnet-5",
    provider: "anthropic",
    thinkingMode: "adaptive",
    supportsEffort: true,
    displayName: "Claude Sonnet 5",
    contextWindow: 1_000_000,
    vision: true,
    inputPricePerMTok: 2,
    outputPricePerMTok: 10,
    enabled: true,
  },
  {
    id: "claude-haiku-4-5",
    provider: "anthropic",
    thinkingMode: "budget",
    supportsEffort: false,
    displayName: "Claude Haiku 4.5",
    contextWindow: 200_000,
    vision: true,
    inputPricePerMTok: 1,
    outputPricePerMTok: 5,
    enabled: true,
  },
  {
    id: "claude-fable-5-1",
    provider: "anthropic",
    thinkingMode: "adaptive",
    supportsEffort: true,
    displayName: "Claude Fable 5.1",
    contextWindow: 1_000_000,
    vision: true,
    inputPricePerMTok: 10,
    outputPricePerMTok: 50,
    // Opt-in: Opus-tier pricing is doubled, so it is not a default choice.
    enabled: false,
  },
];

export function findModel(id: string): ModelInfo | undefined {
  return MODELS.find((m) => m.id === id);
}

/**
 * Cost in micro-dollars. Because prices are quoted per million tokens,
 * `tokens * pricePerMTok` already lands in micro-dollars.
 */
export function costMicros(
  model: ModelInfo,
  inTokens: number,
  outTokens: number,
): number {
  return Math.round(
    inTokens * model.inputPricePerMTok + outTokens * model.outputPricePerMTok,
  );
}
