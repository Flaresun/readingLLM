import { sign, verify } from "hono/jwt";

export const ACCESS_TTL_SECONDS = 60 * 60; // 1 hour
export const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface GoogleIdentity {
  sub: string;
  email: string | null;
}

export class AuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 401,
  ) {
    super(message);
  }
}

/**
 * Verify a Google **access** token (what `chrome.identity.getAuthToken`
 * returns — not an ID token) and confirm it was minted for *us*.
 *
 * The `aud` check is the load-bearing line: without it, anyone could present
 * an access token issued to a different application and we would happily
 * accept it as proof of identity for that user.
 */
export async function verifyGoogleAccessToken(
  accessToken: string,
  expectedClientId: string,
): Promise<GoogleIdentity> {
  const res = await fetch(
    `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
  );
  if (!res.ok) throw new AuthError("bad_google_token", "Google rejected that access token.");

  const info = (await res.json()) as { aud?: string; sub?: string; email?: string };
  if (!info.aud || info.aud !== expectedClientId) {
    throw new AuthError("audience_mismatch", "That token was not issued for this application.");
  }
  if (!info.sub) throw new AuthError("bad_google_token", "Google returned no subject.");

  return { sub: info.sub, email: info.email ?? null };
}

export interface AccessClaims {
  sub: string; // our user id
  typ: "access";
  exp: number;
}

export async function signAccessToken(userId: string, secret: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TTL_SECONDS;
  return sign({ sub: userId, typ: "access", exp } satisfies AccessClaims, secret, "HS256");
}

export async function verifyAccessToken(token: string, secret: string): Promise<AccessClaims> {
  try {
    const claims = (await verify(token, secret, "HS256")) as unknown as AccessClaims;
    if (claims.typ !== "access") throw new Error("wrong token type");
    return claims;
  } catch {
    // Expired and malformed are deliberately indistinguishable to the client:
    // both mean "refresh, then retry once".
    throw new AuthError("token_invalid", "Access token is missing, expired, or malformed.");
  }
}

/** Opaque refresh token. Random, not a JWT — it carries no claims, only identity. */
export function newRefreshToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}
