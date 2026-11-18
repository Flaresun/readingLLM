import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import type { ChatRequest, StreamEvent } from "@readingllm/shared";
import { MODELS, findModel } from "./models";
import { ProviderError, streamForModel, type ProviderKeys } from "./providers/index";

type Env = ProviderKeys & {
  /** If set, every /v1/* route requires `Authorization: Bearer <DEV_TOKEN>`. */
  DEV_TOKEN?: string;
};

const app = new Hono<{ Bindings: Env }>();

// The extension calls from its own chrome-extension:// origin.
app.use("/v1/*", cors({ origin: "*", allowHeaders: ["Content-Type", "Authorization"] }));

// Visiting the bare root is the first thing anyone tries, so make it say
// something useful instead of 404.
app.get("/", (c) =>
  c.json({
    service: "readingllm proxy",
    endpoints: {
      "GET /health": "liveness",
      "GET /v1/models": "model registry (auth required)",
      "POST /v1/chat": "SSE chat completion (auth required)",
    },
    authRequired: Boolean(c.env.DEV_TOKEN),
    hint: c.env.DEV_TOKEN
      ? "Send Authorization: Bearer <DEV_TOKEN> on /v1/* requests."
      : "DEV_TOKEN is unset, so /v1/* is open. Fine for local work only.",
  }),
);

app.get("/health", (c) => c.json({ ok: true, service: "readingllm" }));

/** M1 replaces this with a Google-OAuth-derived session JWT. */
app.use("/v1/*", async (c, next) => {
  const expected = c.env.DEV_TOKEN;
  if (!expected) return next();
  const presented = c.req.header("Authorization")?.replace(/^Bearer\s+/i, "");
  if (presented !== expected) {
    return c.json({ error: { code: "unauthorized", message: "Bad or missing token." } }, 401);
  }
  return next();
});

app.get("/v1/models", (c) => c.json({ models: MODELS.filter((m) => m.enabled) }));

app.post("/v1/chat", async (c) => {
  const body = await c.req.json<ChatRequest>().catch(() => null);
  if (!body?.model || !Array.isArray(body.messages) || body.messages.length === 0) {
    return c.json(
      { error: { code: "bad_request", message: "Expected { model, messages[] }." } },
      400,
    );
  }

  const model = findModel(body.model);
  if (!model || !model.enabled) {
    return c.json(
      { error: { code: "unknown_model", message: `Model "${body.model}" is not available.` } },
      400,
    );
  }

  const controller = new AbortController();

  return streamSSE(c, async (sse) => {
    const send = (event: StreamEvent) => sse.writeSSE({ data: JSON.stringify(event) });
    sse.onAbort(() => controller.abort());

    try {
      for await (const event of streamForModel(model, body, c.env, controller.signal)) {
        await send(event);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      const isProviderError = err instanceof ProviderError;
      await send({
        t: "error",
        code: isProviderError ? err.code : "upstream_error",
        message: err instanceof Error ? err.message : "Unknown upstream failure.",
        retryable: isProviderError ? err.retryable : true,
      });
    }
  });
});

export default app;
