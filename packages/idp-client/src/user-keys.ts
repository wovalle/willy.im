/**
 * End-user API keys, from the consuming app's side.
 *
 * The IdP is the key store: an app mints, lists, revokes and validates `wak_…`
 * keys through the IdP's `user_keys` methods, authenticated with its own
 * scoped `wim_…` key, and never persists a plaintext token or a hash of one.
 * This module is the sugar over those four calls, plus the two things every consumer would
 * otherwise write badly by hand:
 *
 *  - a validation cache. `validate` is a network round trip, and API keys
 *    arrive on the request-per-request hot path. Results are cached by digest
 *    of the token, with a short TTL, and concurrent validations of the same
 *    token share one in-flight request. The cost is revocation lag bounded by
 *    `cache.ttlMs` — pick it deliberately, and call `forget` after a revoke you
 *    performed yourself.
 *  - `authenticate`, which reads the bearer token off a `Request`, validates it
 *    and checks required scopes, returning a discriminated result rather than
 *    throwing, so the caller decides what a 401 looks like.
 *
 * A delegating key (minted with `delegate: true`, an agent's key) may also act
 * on behalf of one of the app's members: the request carries the member's IdP
 * user id in `On-Behalf-Of`, and the IdP answers as that member, with the
 * scopes the key and the member both hold, plus `actor` naming the key.
 *
 * The same validation answers for app tokens (`wat_…`, see `./app-tokens.ts`):
 * an IdP superadmin acting in this app. `kind` says which arrived, and the
 * scope check is wildcard-aware, because an app token carries `["*"]` unless
 * it was narrowed.
 *
 * Only for *secret* credentials. A public write key embedded in a page (an
 * analytics ingest token, say) identifies a site rather than a user, cannot be
 * kept secret, and must not pay a round trip per hit — keep those in the app's
 * own table.
 */

import type { z } from "zod"

import { createManagementApi, type ManagementApiOptions } from "./api.js"
import { grants } from "./claims.js"
import { sha256Base64url } from "./crypto.js"
import type {
  CreateUserApiKeyInput,
  UserApiKeyCreatedSchema,
  UserApiKeySchema,
  UserApiKeyValidationSchema,
} from "./schemas/index.js"

type CreateBody = z.input<typeof CreateUserApiKeyInput>

/** One key as the IdP reports it. Never includes the token or its hash. */
export type UserApiKey = z.output<typeof UserApiKeySchema>

/** What `create` hands back. `token` is the only time the plaintext exists. */
export type MintedUserApiKey = z.output<typeof UserApiKeyCreatedSchema>

/** A validation verdict. A miss is data, not an error — hence `valid: false`. */
export type UserKeyValidation = z.output<typeof UserApiKeyValidationSchema>

/** The `valid: true` half: an end-user key (`kind: "user"`) or an app token (`kind: "app"`). */
export type AuthenticatedKey = Extract<UserKeyValidation, { valid: true }>

export type UserKeyCacheOptions = {
  /** How long a `valid: true` verdict is reused. Default 60s. */
  ttlMs?: number
  /** How long a `valid: false` verdict is reused. Default 10s. */
  missTtlMs?: number
  /** Entry ceiling before the oldest are dropped. Default 1000. */
  max?: number
}

export type UserKeysOptions = ManagementApiOptions & {
  /** The app key these keys belong to — `oauth_client.metadata.app`. */
  app: string
  /** `false` disables caching entirely (every validate is a round trip). */
  cache?: UserKeyCacheOptions | false
  /** Clock seam, for tests. */
  now?: () => number
}

export type ListFilter = {
  userId?: string
  workspaceId?: string
  signal?: AbortSignal
}

export type CreateUserApiKeyInput = CreateBody & { signal?: AbortSignal }

export type AuthenticateOptions = {
  /** Every scope listed must be covered by the key's: exactly, or by `"*"` / `"ns:*"`. */
  scopes?: string[]
  signal?: AbortSignal
}

export type AuthenticateResult =
  | { ok: true; key: AuthenticatedKey }
  | {
      ok: false
      status: 401 | 403
      reason:
        | "missing"
        | Extract<UserKeyValidation, { valid: false }>["reason"]
        | "insufficient_scope"
      /** The scopes that were required but absent, when `insufficient_scope`. */
      missing?: string[]
    }

const DEFAULT_TTL_MS = 60_000
const DEFAULT_MISS_TTL_MS = 10_000
const DEFAULT_MAX = 1000

/** The request header naming the IdP user a delegating key acts for. */
export const ON_BEHALF_OF_HEADER = "On-Behalf-Of"

/** The `On-Behalf-Of` header's IdP user id, or null when absent. */
export function readOnBehalfOf(request: { headers: Headers }): string | null {
  return request.headers.get(ON_BEHALF_OF_HEADER)?.trim() || null
}

/**
 * Reads a presented key off a request: `Authorization: Bearer …` first, then
 * `X-API-Key`. Returns null when neither is present, so "no credential" stays
 * distinguishable from "bad credential".
 */
export function readApiKey(request: { headers: Headers }): string | null {
  const authorization = request.headers.get("authorization")
  if (authorization) {
    const [scheme, ...rest] = authorization.split(" ")
    const value = rest.join(" ").trim()
    if (scheme?.toLowerCase() === "bearer" && value) return value
  }
  return request.headers.get("x-api-key")?.trim() || null
}

type CacheEntry = { verdict: UserKeyValidation; expiresAt: number }

export function createUserKeys(options: UserKeysOptions) {
  const api = createManagementApi(options)
  const app = options.app
  const now = options.now ?? (() => Date.now())

  const caching = options.cache !== false
  const ttlMs = (options.cache || {}).ttlMs ?? DEFAULT_TTL_MS
  const missTtlMs = (options.cache || {}).missTtlMs ?? DEFAULT_MISS_TTL_MS
  const max = (options.cache || {}).max ?? DEFAULT_MAX

  // Keyed by digest, never by the token itself: a heap dump or a logged Map
  // then leaks nothing usable. Insertion-ordered, so the oldest entry is the
  // first key — good enough eviction for a cache this size.
  const cache = new Map<string, CacheEntry>()
  const inFlight = new Map<string, Promise<UserKeyValidation>>()

  // The subject is part of the key: one delegating key answers differently for
  // every member it acts for. `forget(token)` drops all of them.
  const tokenDigest = (token: string) => sha256Base64url(`user-key:${app}:${token}`)
  const entryKey = (digest: string, onBehalfOf?: string) =>
    onBehalfOf ? `${digest}:${onBehalfOf}` : digest

  function remember(key: string, verdict: UserKeyValidation) {
    if (!caching) return
    if (cache.size >= max) {
      const oldest = cache.keys().next()
      if (!oldest.done) cache.delete(oldest.value)
    }
    cache.set(key, { verdict, expiresAt: now() + (verdict.valid ? ttlMs : missTtlMs) })
  }

  async function fetchVerdict(token: string, onBehalfOf: string | undefined, signal?: AbortSignal) {
    return api.call("user_keys.validate", { token, onBehalfOf }, { app, signal })
  }

  /**
   * Validates a presented token. Served from cache when fresh; concurrent
   * callers presenting the same token share one round trip. `fresh: true`
   * bypasses the cache for that call and reseeds it. `onBehalfOf` (an IdP
   * user id) asks a delegating key to act as that member of the app.
   */
  async function validate(
    token: string,
    init: { signal?: AbortSignal; fresh?: boolean; onBehalfOf?: string } = {},
  ): Promise<UserKeyValidation> {
    if (!token) return { valid: false, reason: "not_found" }
    const key = entryKey(await tokenDigest(token), init.onBehalfOf)

    if (!init.fresh && caching) {
      const hit = cache.get(key)
      if (hit && hit.expiresAt > now()) return hit.verdict
      if (hit) cache.delete(key)
      const pending = inFlight.get(key)
      if (pending) return pending
    }

    const request = fetchVerdict(token, init.onBehalfOf, init.signal)
      .then((verdict) => {
        remember(key, verdict)
        return verdict
      })
      .finally(() => {
        inFlight.delete(key)
      })

    // A failed round trip must not be cached — an IdP blip would otherwise
    // lock every caller out for the whole TTL.
    if (caching) inFlight.set(key, request)
    return request
  }

  return {
    validate,

    /** The keys this app has minted, newest first. Optionally filtered. */
    async list(filter: ListFilter = {}): Promise<UserApiKey[]> {
      const { signal, ...where } = filter
      return (await api.call("user_keys.list", where, { app, signal })).keys
    },

    /**
     * Mints a key for one of the app's users. The returned `token` is the only
     * copy — show it once and forget it. Scopes must come from the app's
     * declared product permission catalog; unknown ones are a 422, not a
     * silent drop.
     */
    async create(input: CreateUserApiKeyInput): Promise<MintedUserApiKey> {
      const { signal, ...body } = input
      return api.call("user_keys.mint", body, { app, signal })
    },

    /**
     * Revokes a key by id (idempotent). Cached verdicts for *other* tokens are
     * untouched; this app never saw the revoked plaintext, so the entry for it
     * can only expire on its own TTL. Call `forget(token)` instead when the
     * plaintext is in hand.
     */
    async revoke(id: string, init: { signal?: AbortSignal } = {}): Promise<{ ok: true }> {
      return api.call("user_keys.revoke", { id }, { app, signal: init.signal })
    },

    /**
     * The whole check in one call: read the credential (and `On-Behalf-Of`,
     * when sent) off the request, validate it, and confirm every required scope. Returns a result rather
     * than throwing, so the caller owns the response shape.
     */
    async authenticate(
      request: { headers: Headers },
      init: AuthenticateOptions = {},
    ): Promise<AuthenticateResult> {
      const token = readApiKey(request)
      if (!token) return { ok: false, status: 401, reason: "missing" }

      const onBehalfOf = readOnBehalfOf(request) ?? undefined
      const verdict = await validate(token, { signal: init.signal, onBehalfOf })
      if (!verdict.valid) return { ok: false, status: 401, reason: verdict.reason }

      const required = init.scopes ?? []
      const missing = required.filter((scope) => !grants(verdict.scopes, scope))
      if (missing.length) {
        return { ok: false, status: 403, reason: "insufficient_scope", missing }
      }
      return { ok: true, key: verdict }
    },

    /** Drops one token's cached verdict, or the whole cache when called bare. */
    async forget(token?: string): Promise<void> {
      if (token === undefined) {
        cache.clear()
        return
      }
      const digest = await tokenDigest(token)
      for (const key of [...cache.keys()])
        if (key === digest || key.startsWith(`${digest}:`)) cache.delete(key)
    },
  }
}

export type UserKeys = ReturnType<typeof createUserKeys>
