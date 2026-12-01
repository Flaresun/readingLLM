import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import type { ChatRequest, StreamEvent } from "@readingllm/shared";
import {
  AuthError,
  signAccessToken,
  verifyAccessToken,
  verifyGoogleAccessToken,
  ACCESS_TTL_SECONDS,
} from "./auth";
import {
  appendMessage,
  createThread,
  deleteThread,
  getThread,
  getUser,
  issueRefreshToken,
  listMessages,
  listThreads,
  purgeExpiredThreads,
  recordUsage,
  revokeAllRefreshTokens,
  setStoreHistory,
  upsertUser,
  usageSince,
  userIdForRefreshToken,
  RETENTION_DAYS,
} from "./db";
import { MODELS, findModel } from "./models";
import {
  ProviderError,
  assertProviderKey,
  streamForModel,
  type ProviderKeys,
} from "./providers/index";

type Env = ProviderKeys & {
  DB: D1Database;
  JWT_SECRET: string;
  GOOGLE_CLIENT_ID: string;
  /** Local-dev bypass: a static bearer token standing in for a real session. */
  DEV_TOKEN?: string;
};

type Vars = { userId: string };

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.use("*", cors({ origin: "*", allowHeaders: ["Content-Type", "Authorization"] }));

const fail = (code: string, message: string) => ({ error: { code, message } });

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

app.get("/", (c) =>
  c.json({
    service: "readingllm proxy",
    endpoints: {
      "GET  /health": "liveness",
      "POST /auth/google": "exchange a Google access token for a session",
      "POST /auth/refresh": "mint a new access token",
      "POST /auth/signout": "revoke every refresh token for this user",
      "GET  /v1/me": "current user + settings",
      "GET  /v1/models": "model registry",
      "POST /v1/chat": "SSE chat completion",
      "GET  /v1/threads": "thread list",
      "GET  /v1/usage": "tokens and cost this month",
    },
    devTokenAccepted: Boolean(c.env.DEV_TOKEN),
    retentionDays: RETENTION_DAYS,
  }),
);

app.get("/health", (c) => c.json({ ok: true, service: "readingllm" }));

app.post("/auth/google", async (c) => {
  const body = await c.req.json<{ accessToken?: string }>().catch(() => null);
  if (!body?.accessToken) return c.json(fail("bad_request", "Expected { accessToken }."), 400);
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.JWT_SECRET) {
    return c.json(fail("not_configured", "GOOGLE_CLIENT_ID and JWT_SECRET must be set."), 500);
  }

  try {
    const identity = await verifyGoogleAccessToken(body.accessToken, c.env.GOOGLE_CLIENT_ID);
    const user = await upsertUser(c.env.DB, identity);
    return c.json({
      accessToken: await signAccessToken(user.id, c.env.JWT_SECRET),
      refreshToken: await issueRefreshToken(c.env.DB, user.id),
      expiresIn: ACCESS_TTL_SECONDS,
      user: { id: user.id, email: user.email, storeHistory: user.store_history === 1 },
    });
  } catch (err) {
    if (err instanceof AuthError) return c.json(fail(err.code, err.message), err.status as 401);
    throw err;
  }
});

app.post("/auth/refresh", async (c) => {
  const body = await c.req.json<{ refreshToken?: string }>().catch(() => null);
  if (!body?.refreshToken) return c.json(fail("bad_request", "Expected { refreshToken }."), 400);

  try {
    const userId = await userIdForRefreshToken(c.env.DB, body.refreshToken);
    return c.json({
      accessToken: await signAccessToken(userId, c.env.JWT_SECRET),
      expiresIn: ACCESS_TTL_SECONDS,
    });
  } catch (err) {
    if (err instanceof AuthError) return c.json(fail(err.code, err.message), err.status as 401);
    throw err;
  }
});

// ---------------------------------------------------------------------------
// Auth gate
// ---------------------------------------------------------------------------

app.use("/v1/*", async (c, next) => {
  const presented = c.req.header("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!presented) return c.json(fail("unauthorized", "Missing bearer token."), 401);

  // Local-dev shortcut. The synthetic user is a real row so foreign keys hold.
  if (c.env.DEV_TOKEN && presented === c.env.DEV_TOKEN) {
    const devUser = await upsertUser(c.env.DB, { sub: "dev-local", email: "dev@localhost" });
    c.set("userId", devUser.id);
    return next();
  }

  try {
    const claims = await verifyAccessToken(presented, c.env.JWT_SECRET);
    c.set("userId", claims.sub);
    return next();
  } catch (err) {
    const code = err instanceof AuthError ? err.code : "unauthorized";
    // 401 is the client's signal to refresh once and retry.
    return c.json(fail(code, "Access token is invalid or expired."), 401);
  }
});

app.post("/auth/signout", async (c) => {
  const presented = c.req.header("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!presented) return c.json(fail("unauthorized", "Missing bearer token."), 401);
  try {
    const claims = await verifyAccessToken(presented, c.env.JWT_SECRET);
    await revokeAllRefreshTokens(c.env.DB, claims.sub);
    return c.json({ ok: true });
  } catch {
    return c.json(fail("unauthorized", "Access token is invalid or expired."), 401);
  }
});

// ---------------------------------------------------------------------------
// Authenticated
// ---------------------------------------------------------------------------

app.get("/v1/me", async (c) => {
  const user = await getUser(c.env.DB, c.get("userId"));
  if (!user) return c.json(fail("no_user", "User no longer exists."), 404);
  return c.json({
    id: user.id,
    email: user.email,
    plan: user.plan,
    storeHistory: user.store_history === 1,
    monthlyTokenCap: user.monthly_token_cap,
  });
});

app.patch("/v1/me", async (c) => {
  const body = await c.req.json<{ storeHistory?: boolean }>().catch(() => null);
  if (typeof body?.storeHistory !== "boolean") {
    return c.json(fail("bad_request", "Expected { storeHistory: boolean }."), 400);
  }
  await setStoreHistory(c.env.DB, c.get("userId"), body.storeHistory);
  return c.json({ ok: true, storeHistory: body.storeHistory });
});

app.get("/v1/models", (c) => c.json({ models: MODELS.filter((m) => m.enabled) }));

app.get("/v1/usage", async (c) => {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const totals = await usageSince(c.env.DB, c.get("userId"), Math.floor(+monthStart / 1000));
  return c.json({ periodStart: monthStart.toISOString(), ...totals });
});

app.get("/v1/threads", async (c) =>
  c.json({ threads: await listThreads(c.env.DB, c.get("userId")) }),
);

app.post("/v1/threads", async (c) => {
  const body = await c.req
    .json<{ bookId?: string; bookTitle?: string; surface?: string; title?: string }>()
    .catch(() => null);
  if (!body?.bookId) return c.json(fail("bad_request", "Expected { bookId }."), 400);
  return c.json(
    { thread: await createThread(c.env.DB, c.get("userId"), { ...body, bookId: body.bookId }) },
    201,
  );
});

app.get("/v1/threads/:id", async (c) => {
  const thread = await getThread(c.env.DB, c.get("userId"), c.req.param("id"));
  if (!thread) return c.json(fail("not_found", "No such thread."), 404);
  return c.json({ thread, messages: await listMessages(c.env.DB, thread.id) });
});

app.delete("/v1/threads/:id", async (c) => {
  const removed = await deleteThread(c.env.DB, c.get("userId"), c.req.param("id"));
  if (!removed) return c.json(fail("not_found", "No such thread."), 404);
  return c.json({ ok: true, deleted: c.req.param("id") });
});

app.post("/v1/threads/:id/messages", async (c) => {
  const userId = c.get("userId");
  const user = await getUser(c.env.DB, userId);
  // Respect the retention opt-out: with history off, nothing is written here.
  if (user && user.store_history !== 1) {
    return c.json({ ok: true, stored: false, reason: "history_disabled" });
  }

  const thread = await getThread(c.env.DB, userId, c.req.param("id"));
  if (!thread) return c.json(fail("not_found", "No such thread."), 404);

  const body = await c.req
    .json<{ role?: "user" | "assistant"; content?: string; model?: string; locators?: unknown }>()
    .catch(() => null);
  if (!body?.role || !body.content) {
    return c.json(fail("bad_request", "Expected { role, content }."), 400);
  }

  const message = await appendMessage(c.env.DB, thread.id, {
    role: body.role,
    content: body.content,
    ...(body.model ? { model: body.model } : {}),
    ...(body.locators ? { locators: body.locators } : {}),
  });
  return c.json({ ok: true, stored: true, message }, 201);
});

app.post("/v1/chat", async (c) => {
  const body = await c.req.json<ChatRequest>().catch(() => null);
  if (!body?.model || !Array.isArray(body.messages) || body.messages.length === 0) {
    return c.json(fail("bad_request", "Expected { model, messages[] }."), 400);
  }

  const model = findModel(body.model);
  if (!model || !model.enabled) {
    return c.json(fail("unknown_model", `Model "${body.model}" is not available.`), 400);
  }

  // Before any header is written, so this can still be a real HTTP status.
  try {
    assertProviderKey(model, c.env);
  } catch (err) {
    const pe = err as ProviderError;
    return c.json(fail(pe.code, pe.message), 500);
  }

  const userId = c.get("userId");
  const controller = new AbortController();

  return streamSSE(c, async (sse) => {
    const send = (event: StreamEvent) => sse.writeSSE({ data: JSON.stringify(event) });
    sse.onAbort(() => controller.abort());

    try {
      for await (const event of streamForModel(model, body, c.env, controller.signal)) {
        if (event.t === "usage") {
          // Metering is server-side: never trust a client to report its spend.
          await recordUsage(c.env.DB, userId, {
            model: model.id,
            inTokens: event.inTokens,
            outTokens: event.outTokens,
            costMicros: event.costMicros,
          });
        }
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
      await send({ t: "done", stopReason: "error" });
    }
  });
});

export default {
  fetch: app.fetch,
  /** Nightly retention purge (cron in wrangler.toml). */
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const removed = await purgeExpiredThreads(env.DB);
    console.log(`[retention] purged ${removed} threads older than ${RETENTION_DAYS} days`);
  },
};
