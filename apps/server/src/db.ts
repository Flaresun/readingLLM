import { AuthError, hashToken, newId, newRefreshToken, REFRESH_TTL_SECONDS } from "./auth";
import type { GoogleIdentity } from "./auth";

export interface UserRow {
  id: string;
  google_sub: string;
  email: string | null;
  plan: string;
  monthly_token_cap: number;
  store_history: number;
  created_at: number;
}

export interface ThreadRow {
  id: string;
  user_id: string;
  book_id: string;
  book_title: string | null;
  surface: string | null;
  title: string | null;
  created_at: number;
  updated_at: number;
}

export interface MessageRow {
  id: string;
  thread_id: string;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  locators_json: string | null;
  created_at: number;
}

const now = () => Math.floor(Date.now() / 1000);

/** Threads untouched for this long are deleted by the nightly cron. */
export const RETENTION_DAYS = 90;

// ---------------------------------------------------------------------------
// Users & tokens
// ---------------------------------------------------------------------------

export async function upsertUser(db: D1Database, identity: GoogleIdentity): Promise<UserRow> {
  const existing = await db
    .prepare("SELECT * FROM users WHERE google_sub = ?")
    .bind(identity.sub)
    .first<UserRow>();

  if (existing) {
    if (identity.email && identity.email !== existing.email) {
      await db
        .prepare("UPDATE users SET email = ? WHERE id = ?")
        .bind(identity.email, existing.id)
        .run();
      return { ...existing, email: identity.email };
    }
    return existing;
  }

  const row: UserRow = {
    id: newId("usr"),
    google_sub: identity.sub,
    email: identity.email,
    plan: "free",
    monthly_token_cap: 2_000_000,
    store_history: 1,
    created_at: now(),
  };
  await db
    .prepare(
      `INSERT INTO users (id, google_sub, email, plan, monthly_token_cap, store_history, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.google_sub,
      row.email,
      row.plan,
      row.monthly_token_cap,
      row.store_history,
      row.created_at,
    )
    .run();
  return row;
}

export async function getUser(db: D1Database, userId: string): Promise<UserRow | null> {
  return db.prepare("SELECT * FROM users WHERE id = ?").bind(userId).first<UserRow>();
}

export async function setStoreHistory(
  db: D1Database,
  userId: string,
  enabled: boolean,
): Promise<void> {
  await db
    .prepare("UPDATE users SET store_history = ? WHERE id = ?")
    .bind(enabled ? 1 : 0, userId)
    .run();
}

/** Issue a refresh token; only its hash is persisted. Returns the plaintext. */
export async function issueRefreshToken(db: D1Database, userId: string): Promise<string> {
  const token = newRefreshToken();
  await db
    .prepare(
      `INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(newId("rt"), userId, await hashToken(token), now() + REFRESH_TTL_SECONDS, now())
    .run();
  return token;
}

/**
 * Validate a refresh token and return its user id.
 * M1a does not rotate on use — rotation and replay detection are M5.
 */
export async function userIdForRefreshToken(db: D1Database, token: string): Promise<string> {
  const row = await db
    .prepare(
      `SELECT user_id, expires_at, revoked_at FROM refresh_tokens
       WHERE token_hash = ?`,
    )
    .bind(await hashToken(token))
    .first<{ user_id: string; expires_at: number; revoked_at: number | null }>();

  if (!row) throw new AuthError("refresh_unknown", "Unrecognized refresh token.");
  if (row.revoked_at) throw new AuthError("refresh_revoked", "That session was signed out.");
  if (row.expires_at <= now()) throw new AuthError("refresh_expired", "Please sign in again.");
  return row.user_id;
}

export async function revokeAllRefreshTokens(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare("UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
    .bind(now(), userId)
    .run();
}

// ---------------------------------------------------------------------------
// Threads & messages
// ---------------------------------------------------------------------------

export async function createThread(
  db: D1Database,
  userId: string,
  input: { bookId: string; bookTitle?: string; surface?: string; title?: string },
): Promise<ThreadRow> {
  const row: ThreadRow = {
    id: newId("thr"),
    user_id: userId,
    book_id: input.bookId,
    book_title: input.bookTitle ?? null,
    surface: input.surface ?? null,
    title: input.title ?? null,
    created_at: now(),
    updated_at: now(),
  };
  await db
    .prepare(
      `INSERT INTO threads (id, user_id, book_id, book_title, surface, title, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.user_id,
      row.book_id,
      row.book_title,
      row.surface,
      row.title,
      row.created_at,
      row.updated_at,
    )
    .run();
  return row;
}

export async function listThreads(
  db: D1Database,
  userId: string,
  limit = 50,
): Promise<ThreadRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM threads WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?")
    .bind(userId, limit)
    .all<ThreadRow>();
  return results ?? [];
}

/** Scoped by user_id so one user can never address another user's thread. */
export async function getThread(
  db: D1Database,
  userId: string,
  threadId: string,
): Promise<ThreadRow | null> {
  return db
    .prepare("SELECT * FROM threads WHERE id = ? AND user_id = ?")
    .bind(threadId, userId)
    .first<ThreadRow>();
}

export async function deleteThread(
  db: D1Database,
  userId: string,
  threadId: string,
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM threads WHERE id = ? AND user_id = ?")
    .bind(threadId, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function listMessages(db: D1Database, threadId: string): Promise<MessageRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM messages WHERE thread_id = ? ORDER BY created_at ASC")
    .bind(threadId)
    .all<MessageRow>();
  return results ?? [];
}

export async function appendMessage(
  db: D1Database,
  threadId: string,
  input: {
    role: "user" | "assistant";
    content: string;
    model?: string;
    locators?: unknown;
  },
): Promise<MessageRow> {
  const row: MessageRow = {
    id: newId("msg"),
    thread_id: threadId,
    role: input.role,
    content: input.content,
    model: input.model ?? null,
    locators_json: input.locators ? JSON.stringify(input.locators) : null,
    created_at: now(),
  };
  await db.batch([
    db
      .prepare(
        `INSERT INTO messages (id, thread_id, role, content, model, locators_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        row.id,
        row.thread_id,
        row.role,
        row.content,
        row.model,
        row.locators_json,
        row.created_at,
      ),
    db.prepare("UPDATE threads SET updated_at = ? WHERE id = ?").bind(row.created_at, threadId),
  ]);
  return row;
}

// ---------------------------------------------------------------------------
// Usage & retention
// ---------------------------------------------------------------------------

export async function recordUsage(
  db: D1Database,
  userId: string,
  entry: { model: string; inTokens: number; outTokens: number; costMicros: number },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO usage (id, user_id, model, in_tokens, out_tokens, cost_micros, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      newId("use"),
      userId,
      entry.model,
      entry.inTokens,
      entry.outTokens,
      entry.costMicros,
      now(),
    )
    .run();
}

export async function usageSince(
  db: D1Database,
  userId: string,
  sinceEpochSeconds: number,
): Promise<{ inTokens: number; outTokens: number; costMicros: number }> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(in_tokens), 0)  AS inT,
              COALESCE(SUM(out_tokens), 0) AS outT,
              COALESCE(SUM(cost_micros), 0) AS cost
         FROM usage WHERE user_id = ? AND created_at >= ?`,
    )
    .bind(userId, sinceEpochSeconds)
    .first<{ inT: number; outT: number; cost: number }>();
  return { inTokens: row?.inT ?? 0, outTokens: row?.outT ?? 0, costMicros: row?.cost ?? 0 };
}

/** Nightly cron. Messages go with their thread via ON DELETE CASCADE. */
export async function purgeExpiredThreads(db: D1Database): Promise<number> {
  const cutoff = now() - RETENTION_DAYS * 24 * 60 * 60;
  const res = await db.prepare("DELETE FROM threads WHERE updated_at < ?").bind(cutoff).run();
  return res.meta.changes ?? 0;
}
