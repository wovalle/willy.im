/**
 * Being an OAuth 2.1 resource server against the willy.im IdP — which is what
 * an MCP server is.
 *
 * The MCP authorization spec is plain OAuth with three discovery hops, and
 * every one of them is either served by the IdP already or is a static
 * document this module writes for you:
 *
 *   1. The client hits the resource without a token and gets a 401 carrying
 *      `WWW-Authenticate: Bearer resource_metadata="…"`   → `challenge()`
 *   2. It fetches that URL, the Protected Resource Metadata (RFC 9728), which
 *      names the authorization server                       → `metadata()`
 *   3. It fetches the AS metadata (RFC 8414) from the IdP, registers itself
 *      (RFC 7591), runs authorization code + PKCE with `resource=` (RFC 8707),
 *      and comes back with a JWT access token whose `aud` is this resource.
 *   4. The resource server verifies that JWT against the IdP's JWKS and reads
 *      the permissions claim                                → `authenticate()`
 *
 * Step 4 is the only one with any real code, and it is deliberately small:
 * signature (EdDSA/Ed25519, ES256 or RS256 via WebCrypto — no jose, no deps),
 * issuer, audience, time. The permissions on the token were computed by the
 * IdP for the app that owns this resource (the same way a browser session's
 * are), so the app looks nothing up — it reads a claim and matches it with
 * `grants()` like everywhere else.
 *
 * The signature check and JWKS caching live in `./jwt.ts`, shared with the
 * back-channel logout receiver.
 */

import { ActorSchema, grants, type Actor } from "./claims.js"
import { createJwtVerifier } from "./jwt.js"

export const PERMISSIONS_CLAIM = "https://willy.im/permissions"
export const APP_CLAIM = "https://willy.im/app"

export type ResourceServerOptions = {
  /** The IdP's OAuth issuer — `https://idp.willy.im/auth` (note the /auth). */
  issuer: string
  /**
   * This server's canonical URI, exactly as registered on the application in
   * the IdP (`resources`) — e.g. `https://bender.romo.fyi/mcp`. It is the
   * audience a token must carry, compared byte for byte.
   */
  resource: string
  /** Defaults to `${issuer}/jwks`. */
  jwksUrl?: string
  /** Advertised in the metadata document. Informational only. */
  scopesSupported?: string[]
  /** How long a fetched JWKS is reused. Default 10 minutes. */
  jwksTtlMs?: number
  /** Clock skew tolerated on exp/nbf. Default 60s. */
  leewaySeconds?: number
  fetch?: typeof fetch
  /** Clock seam, for tests. */
  now?: () => number
}

/** A verified access token, reduced to what an app acts on. */
export type VerifiedAccessToken = {
  /** The IdP user id — the same `sub` a session or a wak_ key resolves to. */
  sub: string
  /** The app the permissions are for (the owner of `resource`), when present. */
  app: string | null
  /** The user's product permissions for that app. Match with `has()`/`grants()`. */
  permissions: string[]
  /** Space-delimited OAuth scopes on the token (openid/profile/…), if any. */
  scopes: string[]
  /**
   * Who really acts, from the RFC 8693 `act` claim: an IdP admin impersonating
   * `sub`. Null when `sub` acts for themselves. Record it in the audit; never
   * branch authorization on it.
   */
  actor: Actor | null
  /** Everything else on the token, for a caller that needs a raw claim. */
  claims: Record<string, unknown>
}

export type AuthResult =
  | { ok: true; token: VerifiedAccessToken }
  | { ok: false; status: 401 | 403; error: string; description: string }

const DEFAULT_LEEWAY_S = 60

export function createResourceServer(options: ResourceServerOptions) {
  const now = options.now ?? (() => Date.now())
  const leeway = (options.leewaySeconds ?? DEFAULT_LEEWAY_S) * 1000
  const jwt = createJwtVerifier({
    jwksUrl: options.jwksUrl ?? `${options.issuer.replace(/\/$/, "")}/jwks`,
    jwksTtlMs: options.jwksTtlMs,
    fetch: options.fetch,
    now,
  })

  /**
   * Verifies a raw bearer token. Returns a discriminated result rather than
   * throwing, so the caller owns the response shape. `insufficient_scope` is a
   * 403; everything about the token being absent or bad is a 401.
   */
  async function verify(token: string): Promise<AuthResult> {
    const verified = await jwt.verify(token)
    if (!verified.ok) {
      return { ok: false, status: 401, error: "invalid_token", description: verified.description }
    }
    const { claims } = verified

    if (claims.iss !== options.issuer) {
      return { ok: false, status: 401, error: "invalid_token", description: "Wrong issuer." }
    }
    const aud = claims.aud
    const audOk = Array.isArray(aud) ? aud.includes(options.resource) : aud === options.resource
    if (!audOk) {
      return { ok: false, status: 401, error: "invalid_token", description: "Token is for a different resource." }
    }
    const t = now()
    if (typeof claims.exp === "number" && t > claims.exp * 1000 + leeway) {
      return { ok: false, status: 401, error: "invalid_token", description: "Token expired." }
    }
    if (typeof claims.nbf === "number" && t < claims.nbf * 1000 - leeway) {
      return { ok: false, status: 401, error: "invalid_token", description: "Token not yet valid." }
    }

    const permissions = Array.isArray(claims[PERMISSIONS_CLAIM])
      ? (claims[PERMISSIONS_CLAIM] as unknown[]).filter((p): p is string => typeof p === "string")
      : []
    const scopes = typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : []
    return {
      ok: true,
      token: {
        sub: String(claims.sub ?? ""),
        app: typeof claims[APP_CLAIM] === "string" ? (claims[APP_CLAIM] as string) : null,
        permissions,
        scopes,
        actor: ActorSchema.safeParse(claims.act).data ?? null,
        claims,
      },
    }
  }

  /**
   * The whole check off a `Request`: pull the bearer, verify it, and confirm
   * every required permission (wildcard-aware via `grants()`). Returns a
   * result rather than throwing.
   */
  async function authenticate(
    request: { headers: { get(name: string): string | null } },
    init: { permissions?: string[] } = {},
  ): Promise<AuthResult> {
    const authz = request.headers.get("authorization")
    const bearer = authz && /^Bearer\s+(.+)$/i.exec(authz.trim())?.[1]
    if (!bearer) {
      return { ok: false, status: 401, error: "invalid_token", description: "No bearer token." }
    }
    const verified = await verify(bearer.trim())
    if (!verified.ok) return verified
    const missing = (init.permissions ?? []).filter((p) => !grants(verified.token.permissions, p))
    if (missing.length) {
      return {
        ok: false,
        status: 403,
        error: "insufficient_scope",
        description: `Missing permission(s): ${missing.join(", ")}.`,
      }
    }
    return verified
  }

  /**
   * The `WWW-Authenticate` value for a 401, pointing a client at the metadata
   * document so it can discover how to get a token (RFC 9728 §5.1).
   */
  function challenge(error?: { error: string; description: string }): string {
    const parts = [
      `Bearer resource_metadata="${options.resource}/.well-known/oauth-protected-resource"`,
    ]
    if (error) parts.push(`error="${error.error}"`, `error_description="${error.description}"`)
    return parts.join(", ")
  }

  /**
   * The Protected Resource Metadata document (RFC 9728) — served at
   * `/.well-known/oauth-protected-resource`. It names this resource and the
   * IdP as its authorization server; the client takes it from there.
   */
  function metadata(): Record<string, unknown> {
    return {
      resource: options.resource,
      authorization_servers: [options.issuer],
      bearer_methods_supported: ["header"],
      ...(options.scopesSupported ? { scopes_supported: options.scopesSupported } : {}),
    }
  }

  return { verify, authenticate, challenge, metadata }
}

export type ResourceServer = ReturnType<typeof createResourceServer>
