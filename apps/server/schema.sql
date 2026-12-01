-- readingLLM D1 schema (M1a)
-- Apply locally:  npm run db:local
-- Apply remotely: npx wrangler d1 execute readingllm --remote --file=./schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id                TEXT PRIMARY KEY,
  google_sub        TEXT UNIQUE NOT NULL,
  email             TEXT,
  plan              TEXT    NOT NULL DEFAULT 'free',
  monthly_token_cap INTEGER NOT NULL DEFAULT 2000000,
  -- 0 → threads stay in the browser and never reach this database. Stored
  -- messages contain verbatim book excerpts, so this is opt-out, not a setting
  -- we bolt on later.
  store_history     INTEGER NOT NULL DEFAULT 1,
  created_at        INTEGER NOT NULL
);

-- We store only a SHA-256 hash of each refresh token. A dump of this table
-- therefore yields nothing usable — the same reason you never store passwords.
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT    NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id, expires_at);

CREATE TABLE IF NOT EXISTS threads (
  id         TEXT PRIMARY KEY,
  user_id    TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id    TEXT    NOT NULL,
  book_title TEXT,
  surface    TEXT,
  title      TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_threads_user    ON threads(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_threads_book    ON threads(user_id, book_id);

CREATE TABLE IF NOT EXISTS messages (
  id            TEXT PRIMARY KEY,
  thread_id     TEXT    NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  role          TEXT    NOT NULL CHECK (role IN ('user', 'assistant')),
  content       TEXT    NOT NULL,
  model         TEXT,
  locators_json TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, created_at);

-- Never holds message content: token counts and cost only.
CREATE TABLE IF NOT EXISTS usage (
  id          TEXT PRIMARY KEY,
  user_id     TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  model       TEXT    NOT NULL,
  in_tokens   INTEGER NOT NULL,
  out_tokens  INTEGER NOT NULL,
  cost_micros INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_user ON usage(user_id, created_at DESC);
