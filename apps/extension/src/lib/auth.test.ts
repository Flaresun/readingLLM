import { describe, expect, it, vi } from "vitest";
import { AuthLostError, createAuthedFetch, type TokenStore } from "./auth";

/** In-memory stand-in for chrome.storage. */
function fakeStore(initial: { access?: string | null; refresh?: string | null } = {}): TokenStore {
  let access = initial.access ?? null;
  let refresh = initial.refresh ?? null;
  return {
    getAccess: async () => access,
    setAccess: async (t) => void (access = t),
    getRefresh: async () => refresh,
    setRefresh: async (t) => void (refresh = t),
    clear: async () => {
      access = null;
      refresh = null;
    },
  };
}

/**
 * Fake server. Accepts exactly one access token; anything else is 401.
 * Records every Authorization header it saw.
 */
function fakeServer(validToken: string) {
  const seen: (string | null)[] = [];
  let accepted = validToken;
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const auth = new Headers(init?.headers).get("Authorization");
    seen.push(auth);
    if (auth === `Bearer ${accepted}`) return new Response('{"ok":true}', { status: 200 });
    return new Response('{"error":{"code":"token_invalid"}}', { status: 401 });
  });
  return { fetchImpl, seen, rotate: (t: string) => (accepted = t) };
}

describe("authedFetch", () => {
  it("attaches the access token and returns the response", async () => {
    const server = fakeServer("good");
    const authedFetch = createAuthedFetch({
      store: fakeStore({ access: "good", refresh: "r1" }),
      apiBase: "http://x",
      fetchImpl: server.fetchImpl as unknown as typeof fetch,
      requestAccessToken: async () => "unused",
    });

    const res = await authedFetch("/v1/me");
    expect(res.status).toBe(200);
    expect(server.seen).toEqual(["Bearer good"]);
  });

  it("preserves headers the caller passed", async () => {
    const server = fakeServer("good");
    const authedFetch = createAuthedFetch({
      store: fakeStore({ access: "good", refresh: "r1" }),
      apiBase: "http://x",
      fetchImpl: server.fetchImpl as unknown as typeof fetch,
      requestAccessToken: async () => "unused",
    });

    await authedFetch("/v1/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const headers = new Headers(server.fetchImpl.mock.calls[0]![1]!.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("Authorization")).toBe("Bearer good");
  });

  it("refreshes once and retries after a 401", async () => {
    const server = fakeServer("fresh"); // stored token is stale
    const refresh = vi.fn(async () => "fresh");
    const store = fakeStore({ access: "stale", refresh: "r1" });
    const authedFetch = createAuthedFetch({
      store,
      apiBase: "http://x",
      fetchImpl: server.fetchImpl as unknown as typeof fetch,
      requestAccessToken: refresh,
    });

    const res = await authedFetch("/v1/me");
    expect(res.status).toBe(200);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(server.seen).toEqual(["Bearer stale", "Bearer fresh"]);
    // The new token must be persisted, not just used once.
    expect(await store.getAccess()).toBe("fresh");
  });

  // The headline requirement.
  it("issues EXACTLY ONE refresh for ten concurrent 401s", async () => {
    const server = fakeServer("fresh");
    const refresh = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 10)); // refresh takes a moment
      return "fresh";
    });
    const authedFetch = createAuthedFetch({
      store: fakeStore({ access: "stale", refresh: "r1" }),
      apiBase: "http://x",
      fetchImpl: server.fetchImpl as unknown as typeof fetch,
      requestAccessToken: refresh,
    });

    const results = await Promise.all(Array.from({ length: 10 }, () => authedFetch("/v1/me")));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("retries at most once — a server that always 401s must not spin", async () => {
    const server = fakeServer("never-matches");
    const refresh = vi.fn(async () => "still-wrong");
    const authedFetch = createAuthedFetch({
      store: fakeStore({ access: "stale", refresh: "r1" }),
      apiBase: "http://x",
      fetchImpl: server.fetchImpl as unknown as typeof fetch,
      requestAccessToken: refresh,
    });

    const res = await authedFetch("/v1/me");
    expect(res.status).toBe(401); // surfaced, not swallowed
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(server.fetchImpl).toHaveBeenCalledTimes(2); // original + one retry
  });

  it("reports auth lost when there is no refresh token", async () => {
    const server = fakeServer("good");
    const onAuthLost = vi.fn();
    const authedFetch = createAuthedFetch({
      store: fakeStore({ access: "stale", refresh: null }),
      apiBase: "http://x",
      fetchImpl: server.fetchImpl as unknown as typeof fetch,
      requestAccessToken: async () => "unused",
      onAuthLost,
    });

    await expect(authedFetch("/v1/me")).rejects.toThrow(AuthLostError);
    expect(onAuthLost).toHaveBeenCalled();
  });

  it("does not stay poisoned after a failed refresh", async () => {
    const server = fakeServer("fresh");
    let attempt = 0;
    const refresh = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) throw new AuthLostError();
      return "fresh";
    });
    const authedFetch = createAuthedFetch({
      store: fakeStore({ access: "stale", refresh: "r1" }),
      apiBase: "http://x",
      fetchImpl: server.fetchImpl as unknown as typeof fetch,
      requestAccessToken: refresh,
    });

    await expect(authedFetch("/v1/me")).rejects.toThrow();
    // A later call must be able to refresh again, not inherit the dead promise.
    const res = await authedFetch("/v1/me");
    expect(res.status).toBe(200);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
