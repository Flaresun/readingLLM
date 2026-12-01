/**
 * Session handling.
 *
 * Token split, and why:
 * - **access token** (1h) → `chrome.storage.session`. In-memory, cleared when
 *   the browser closes, and — the real reason — `storage.session` defaults to
 *   TRUSTED_CONTEXTS, so our content script (which runs on every http(s) page)
 *   cannot read it. `storage.local` *is* content-script readable.
 * - **refresh token** (7d) → `chrome.storage.local`. It has to survive a
 *   browser restart; that is its entire job.
 *
 * The service worker is evicted after ~30s idle, so neither token can live in
 * a module variable — a 7-day session would become a 30-second one.
 */

export interface TokenStore {
  getAccess(): Promise<string | null>;
  setAccess(token: string): Promise<void>;
  getRefresh(): Promise<string | null>;
  setRefresh(token: string): Promise<void>;
  clear(): Promise<void>;
}

export const chromeTokenStore: TokenStore = {
  async getAccess() {
    const { accessToken } = await chrome.storage.session.get("accessToken");
    return (accessToken as string | undefined) ?? null;
  },
  async setAccess(token) {
    await chrome.storage.session.set({ accessToken: token });
  },
  async getRefresh() {
    const { refreshToken } = await chrome.storage.local.get("refreshToken");
    return (refreshToken as string | undefined) ?? null;
  },
  async setRefresh(token) {
    await chrome.storage.local.set({ refreshToken: token });
  },
  async clear() {
    await chrome.storage.session.remove("accessToken");
    await chrome.storage.local.remove("refreshToken");
  },
};

export class AuthLostError extends Error {
  constructor(message = "Your session expired. Please sign in again.") {
    super(message);
    this.name = "AuthLostError";
  }
}

/** Exchange a refresh token for a fresh access token. Throws AuthLostError. */
export async function requestAccessToken(
  apiBase: string,
  refreshToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${apiBase}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  if (!res.ok) throw new AuthLostError();
  const data = (await res.json()) as { accessToken?: string };
  if (!data.accessToken) throw new AuthLostError();
  return data.accessToken;
}

/**
 * Interactive Google sign-in. `getAuthToken` hands back an *access* token (not
 * an ID token); the server verifies it with Google and checks the audience
 * before trusting the identity.
 */
export async function signInWithGoogle(
  apiBase: string,
  store: TokenStore = chromeTokenStore,
): Promise<{ id: string; email: string | null }> {
  const googleToken = await chrome.identity.getAuthToken({ interactive: true });
  const token = typeof googleToken === "string" ? googleToken : googleToken?.token;
  if (!token) throw new Error("Google sign-in was cancelled.");

  const res = await fetch(`${apiBase}/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessToken: token }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Sign-in failed (${res.status}). ${detail.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; email: string | null };
  };
  await store.setAccess(data.accessToken);
  await store.setRefresh(data.refreshToken);
  return data.user;
}

export async function signOut(apiBase: string, store: TokenStore = chromeTokenStore) {
  const access = await store.getAccess();
  if (access) {
    await fetch(`${apiBase}/auth/signout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access}` },
    }).catch(() => undefined);
  }
  await store.clear();
}

export interface AuthedFetchDeps {
  store: TokenStore;
  apiBase: string;
  fetchImpl?: typeof fetch;
  /** Swap in a fake for tests. Defaults to the real /auth/refresh call. */
  requestAccessToken?: (refreshToken: string) => Promise<string>;
  /** Called when refresh itself fails — the user must sign in again. */
  onAuthLost?: () => void;
}

/**
 * Build a fetch that attaches the access token and recovers from expiry.
 *
 * Returned function: `(path, init) => Promise<Response>` where `path` is
 * relative to `apiBase` (e.g. "/v1/chat").
 */
export function createAuthedFetch(deps: AuthedFetchDeps) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const refresh =
    deps.requestAccessToken ??
    ((token: string) => requestAccessToken(deps.apiBase, token, fetchImpl));

  /** Holds the in-progress refresh so concurrent callers can await the same one. */
  let inFlightRefresh: Promise<string> | null = null;

  return async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
    // TODO(human): attach the access token, and on a 401 refresh once and retry.
    //
    // Goal: every request carries `Authorization: Bearer <access token>`. If the
    //   server answers 401, obtain a new access token and retry the SAME request
    //   exactly once. If ten requests 401 at the same moment, EXACTLY ONE refresh
    //   may be issued — the other nine must await that same promise. Firing ten
    //   refreshes is the classic bug: a refresh storm, and with rotation enabled
    //   later it would invalidate its own tokens.
    //
    // Inputs/outputs: `path` is relative to `deps.apiBase`; merge your headers
    //   into `init.headers` without discarding what the caller passed. Return the
    //   final `Response` — including a 401 if the retry also fails, so callers can
    //   see it. Throw `AuthLostError` only when refresh itself is impossible.
    //
    // Available to you: `deps.store.getAccess/setAccess/getRefresh`, `refresh(token)`,
    //   `deps.onAuthLost?.()`, and the `inFlightRefresh` slot declared above.
    //
    // Concepts: single-flight / promise coalescing (store the promise, not the
    //   result); retry-once semantics (never loop — a persistently-401ing server
    //   must not spin); why the slot must be cleared in a `finally`.
    //
    // Edge cases: no access token stored yet (refresh first, or just send the
    //   request?); no refresh token either (→ `onAuthLost`, throw `AuthLostError`);
    //   refresh rejects (every waiter must see the failure, and the slot must not
    //   stay poisoned); a request body that is a stream — can you safely retry it?
    //   (Note what this means for `POST /v1/chat`.)
    //
    // Hints available: ask for hint 1 / 2 / 3
    void fetchImpl;
    void refresh;
    void inFlightRefresh;
    throw new Error("authedFetch: not implemented yet (TODO(human) #1)");
  };
}
