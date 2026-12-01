import Anthropic from "@anthropic-ai/sdk";
import type { ChatRequest, ModelInfo, StreamEvent } from "@readingllm/shared";
import { costMicros } from "../models";

/**
 * Anthropic -> normalized StreamEvent.
 *
 * Deltas come from the event stream; tool calls and usage come from
 * `finalMessage()`, which has already reassembled streamed tool arguments into
 * parsed objects — so we never hand-accumulate `input_json_delta` fragments.
 */
export async function* streamAnthropic(
  apiKey: string,
  model: ModelInfo,
  req: ChatRequest,
  signal: AbortSignal,
): AsyncGenerator<StreamEvent> {
  const client = new Anthropic({ apiKey });
  const maxTokens = req.maxTokens ?? 16_000;

  // Thinking config is per-model: adaptive is rejected on Haiku 4.5 and older,
  // which still take an explicit token budget (minimum 1024, and it must leave
  // room under max_tokens). Below that headroom we simply omit thinking.
  const MIN_BUDGET = 1024;
  const thinking: Anthropic.Beta.Messages.BetaThinkingConfigParam | undefined =
    model.thinkingMode === "adaptive"
      ? // `summarized` is an explicit opt-in: the default ("omitted") shows the
        // reader a long silent pause before the first visible token.
        { type: "adaptive", display: "summarized" }
      : model.thinkingMode === "budget" && maxTokens >= MIN_BUDGET * 2
        ? { type: "enabled", budget_tokens: Math.min(8192, maxTokens - MIN_BUDGET) }
        : undefined;

  const stream = client.beta.messages.stream(
    {
      model: model.id, // the validated registry id, not the raw wire string
      max_tokens: maxTokens,
      ...(req.system ? { system: req.system } : {}),
      messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
      ...(thinking ? { thinking } : {}),
      // `output_config.effort` errors outright on models that don't accept it.
      ...(model.supportsEffort ? { output_config: { effort: req.effort ?? "high" } } : {}),
      // Server-side refusal fallback: on a policy decline the API re-runs the
      // request on a fallback model inside the same call, routed by category.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    },
    { signal },
  );

  for await (const event of stream) {
    if (event.type !== "content_block_delta") continue;
    if (event.delta.type === "text_delta") {
      yield { t: "delta", text: event.delta.text };
    } else if (event.delta.type === "thinking_delta") {
      yield { t: "thinking", text: event.delta.thinking };
    }
  }

  const final = await stream.finalMessage();

  for (const block of final.content) {
    if (block.type === "tool_use") {
      yield { t: "tool_call", id: block.id, name: block.name, args: block.input };
    }
  }

  const inTokens = final.usage.input_tokens ?? 0;
  const outTokens = final.usage.output_tokens ?? 0;
  yield {
    t: "usage",
    inTokens,
    outTokens,
    costMicros: costMicros(model, inTokens, outTokens),
  };

  // `stop_details` is populated only on a refusal — always guard before reading.
  if (final.stop_reason === "refusal") {
    const category = final.stop_details?.type === "refusal" ? final.stop_details.category : null;
    yield {
      t: "error",
      code: "refusal",
      message: `The model declined this request${category ? ` (${category})` : ""}.`,
      retryable: false,
    };
  }

  yield { t: "done", stopReason: final.stop_reason ?? "end_turn" };
}
