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

  const stream = client.beta.messages.stream(
    {
      model: req.model,
      max_tokens: req.maxTokens ?? 16_000,
      ...(req.system ? { system: req.system } : {}),
      messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
      // Adaptive thinking is the only on-mode on current models. `summarized`
      // is an explicit opt-in: the default ("omitted") would show the reader a
      // long silent pause before the first visible token.
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort: req.effort ?? "high" },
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
