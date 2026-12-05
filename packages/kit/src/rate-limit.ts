import { publicError } from "./method.js"
import type { Limiter } from "./types.js"

/**
 * Seconds a rate-limited caller is told to wait. A Cloudflare binding counts in
 * windows of 10 or 60 s and doesn't say which, so this is the longest.
 */
export const RETRY_AFTER = 60

/**
 * The 429 for `what` (a method name, a route): `Retry-After` for HTTP clients,
 * and a message a model reads as "wait, then retry" when MCP passes it on.
 */
export const rateLimited = (what: string) =>
  publicError(
    Response.json(
      {
        error: `rate limited: too many calls to ${what}. Wait up to ${RETRY_AFTER} s before calling it again; other methods still work.`,
        retryAfter: RETRY_AFTER,
      },
      { status: 429, headers: { "Retry-After": String(RETRY_AFTER) } },
    ),
  )

/**
 * Spends one call of `limiter` for `key`. Returns the 429 to answer with when the
 * budget is spent, null when the call fits. For routes that aren't kit methods:
 *
 *   const limited = await rateLimit(env.LIMIT_SIGN_IN, `ip:${ip}`, "sign-in")
 *   if (limited) return limited
 */
export async function rateLimit(limiter: Limiter, key: string, what = "this endpoint") {
  const { success } = await limiter.limit({ key })
  return success ? null : rateLimited(what)
}

/** What a bound method needs to spend its limit: `createApp`'s `rateLimits` and `rateLimitKey`. */
export type RateLimits = {
  limiters: object
  key: (ctx: any) => string
}

const isLimiter = (value: unknown): value is Limiter =>
  typeof (value as Limiter | undefined)?.limit === "function"

/**
 * Spends one call of a method's limit (`contract.rateLimit`, `KIT_LIMIT` when
 * omitted) for the caller, or throws the 429. A binding the app's `rateLimits`
 * doesn't return is a deployment mistake, not the caller's: it throws, so it
 * surfaces at once instead of leaving the method unlimited.
 */
export async function spend(
  limits: RateLimits,
  ctx: unknown,
  name: string | false | undefined,
  what: string,
) {
  if (name === false) return
  const binding = name ?? "KIT_LIMIT"
  const limiter = (limits.limiters as Record<string, unknown>)[binding]
  if (!isLimiter(limiter))
    throw new Error(
      `kit: ${what} spends rate limit "${binding}", which rateLimits doesn't return; add the binding to wrangler.jsonc`,
    )
  const limited = await rateLimit(limiter, `${binding}:${limits.key(ctx)}`, what)
  if (limited) throw limited
}
