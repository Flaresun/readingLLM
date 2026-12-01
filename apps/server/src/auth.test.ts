import { describe, expect, it, vi, afterEach } from "vitest";
import {
  AuthError,
  hashToken,
  newRefreshToken,
  signAccessToken,
  verifyAccessToken,
  verifyGoogleAccessToken,
} from "./auth";

const SECRET = "test-secret";

describe("access tokens", () => {
  it("round-trips a user id", async () => {
    const token = await signAccessToken("usr_abc", SECRET);
    const claims = await verifyAccessToken(token, SECRET);
    expect(claims.sub).toBe("usr_abc");
    expect(claims.typ).toBe("access");
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await signAccessToken("usr_abc", "other-secret");
    await expect(verifyAccessToken(token, SECRET)).rejects.toThrow(AuthError);
  });

  it("rejects garbage", async () => {
    await expect(verifyAccessToken("not.a.jwt", SECRET)).rejects.toThrow(AuthError);
  });

  it("rejects an expired token", async () => {
    // Sign normally, then rewind the clock past the 1h TTL.
    const token = await signAccessToken("usr_abc", SECRET);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    await expect(verifyAccessToken(token, SECRET)).rejects.toThrow(AuthError);
    vi.useRealTimers();
  });
});

describe("refresh tokens", () => {
  it("are unique and opaque", () => {
    const seen = new Set(Array.from({ length: 200 }, () => newRefreshToken()));
    expect(seen.size).toBe(200);
    for (const t of seen) expect(t).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });

  it("hash deterministically, and the hash is not the token", async () => {
    const token = newRefreshToken();
    expect(await hashToken(token)).toBe(await hashToken(token));
    expect(await hashToken(token)).not.toBe(token);
    expect(await hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("verifyGoogleAccessToken", () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubGoogle = (body: unknown, ok = true) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 400 })),
    );

  it("accepts a token minted for our client id", async () => {
    stubGoogle({ aud: "ours.apps.googleusercontent.com", sub: "google-123", email: "a@b.com" });
    const identity = await verifyGoogleAccessToken("tok", "ours.apps.googleusercontent.com");
    expect(identity).toEqual({ sub: "google-123", email: "a@b.com" });
  });

  // The whole point of the aud check: a token minted for a DIFFERENT app is a
  // valid Google token, and accepting it would let anyone impersonate a user.
  it("rejects a token minted for someone else's client id", async () => {
    stubGoogle({ aud: "attacker.apps.googleusercontent.com", sub: "google-123" });
    await expect(verifyGoogleAccessToken("tok", "ours.apps.googleusercontent.com")).rejects.toThrow(
      /not issued for this application/,
    );
  });

  it("rejects when Google itself refuses the token", async () => {
    stubGoogle({ error: "invalid_token" }, false);
    await expect(verifyGoogleAccessToken("tok", "ours.apps.googleusercontent.com")).rejects.toThrow(
      AuthError,
    );
  });

  it("rejects a response with no subject", async () => {
    stubGoogle({ aud: "ours.apps.googleusercontent.com" });
    await expect(verifyGoogleAccessToken("tok", "ours.apps.googleusercontent.com")).rejects.toThrow(
      /no subject/,
    );
  });
});
