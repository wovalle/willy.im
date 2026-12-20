/**
 * OIDC Back-Channel Logout 1.0, the relying party's half: the IdP POSTs a
 * signed logout token to the app when someone's access there should end (they
 * signed out of the IdP, an admin ended their sessions, they were removed from
 * the app), and the app drops their sessions without waiting for the next
 * `/userinfo` refresh to notice.
 *
 * This module only decides whether a token is genuine and whom it names
 * (§2.6): signed by the IdP's key, `iss` the IdP, `aud` this client, the
 * back-channel logout event present, no `nonce`, recently issued. Acting on it
 * is `Idp.backchannelLogout` (./session.ts); serving it is `createAuthRoute`.
 */

import type { JwtVerifier } from "./jwt.js"

export const BACKCHANNEL_LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout"

/** The media type a logout token's `typ` header names, when it names one (§2.4). */
const LOGOUT_TOKEN_TYPES = new Set(["logout+jwt", "application/logout+jwt"])

export type LogoutTokenCheck = {
  /** The IdP's issuer, compared to `iss` exactly (trailing slash ignored). */
  issuer: string
  /** This app's OAuth client id; `aud` must name it. */
  clientId: string
  verifier: JwtVerifier
  now: () => number
  /** How old `iat` may be. Default 5 minutes. */
  maxAgeMs?: number
  /** Clock skew tolerated on `iat` and `exp`. Default 60s. */
  leewayMs?: number
}

/** Whom a genuine logout token names. `sid` is the IdP session id, when it sent one. */
export type LogoutTokenResult =
  | { ok: true; sub: string; sid: string | null }
  | { ok: false; error: string }

const DEFAULT_MAX_AGE_MS = 5 * 60_000
const DEFAULT_LEEWAY_MS = 60_000

export async function verifyLogoutToken(token: string, check: LogoutTokenCheck): Promise<LogoutTokenResult> {
  const verified = await check.verifier.verify(token)
  if (!verified.ok) return { ok: false, error: verified.description }
  const { header, claims } = verified

  if (header.typ !== undefined && !LOGOUT_TOKEN_TYPES.has(header.typ.toLowerCase()))
    return { ok: false, error: "Not a logout token (typ)." }
  if (claims.iss !== check.issuer.replace(/\/+$/, "")) return { ok: false, error: "Wrong issuer." }
  const aud = claims.aud
  if (!(Array.isArray(aud) ? aud.includes(check.clientId) : aud === check.clientId))
    return { ok: false, error: "Token is for a different client." }

  const now = check.now()
  const leeway = check.leewayMs ?? DEFAULT_LEEWAY_MS
  if (typeof claims.iat !== "number") return { ok: false, error: "Missing iat." }
  const issuedAt = claims.iat * 1000
  if (issuedAt > now + leeway || now - issuedAt > (check.maxAgeMs ?? DEFAULT_MAX_AGE_MS))
    return { ok: false, error: "Token is not fresh." }
  if (typeof claims.exp === "number" && now > claims.exp * 1000 + leeway) return { ok: false, error: "Token expired." }

  const events = claims.events as Record<string, unknown> | undefined
  const event = events && typeof events === "object" ? events[BACKCHANNEL_LOGOUT_EVENT] : undefined
  if (!event || typeof event !== "object") return { ok: false, error: "Missing the back-channel logout event." }
  // §2.4: a nonce here means someone is replaying an ID token as a logout token.
  if ("nonce" in claims) return { ok: false, error: "A logout token must not carry a nonce." }

  // The store logs out by subject; a sid-only token would name nobody it can find.
  if (typeof claims.sub !== "string" || !claims.sub) return { ok: false, error: "Missing sub." }
  return { ok: true, sub: claims.sub, sid: typeof claims.sid === "string" ? claims.sid : null }
}
