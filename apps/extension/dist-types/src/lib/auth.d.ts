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
export declare const chromeTokenStore: TokenStore;
export declare class AuthLostError extends Error {
  constructor(message?: string);
}
/** Exchange a refresh token for a fresh access token. Throws AuthLostError. */
export declare function requestAccessToken(
  apiBase: string,
  refreshToken: string,
  fetchImpl?: typeof fetch,
): Promise<string>;
/**
 * Interactive Google sign-in. `getAuthToken` hands back an *access* token (not
 * an ID token); the server verifies it with Google and checks the audience
 * before trusting the identity.
 */
export declare function signInWithGoogle(
  apiBase: string,
  store?: TokenStore,
): Promise<{
  id: string;
  email: string | null;
}>;
export declare function signOut(apiBase: string, store?: TokenStore): Promise<void>;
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
export declare function createAuthedFetch(
  deps: AuthedFetchDeps,
): (path: string, init?: RequestInit) => Promise<Response>;
