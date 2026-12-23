/**
 * The OIDC authorize request, carried through /login and /consent.
 *
 * When /auth/oauth2/authorize needs the user (to sign in, or to consent) it
 * redirects here with the authorize params plus a signature (`sig`) that
 * expires (`exp`, codeExpiresIn: 10 minutes). The oauth-provider client plugin
 * attaches that query to every POST the page makes, and the server rejects the
 * whole request with `400 invalid_signature` once `exp` has passed — so a
 * sign-in page left open past that could not sign anyone in, by any method.
 *
 * An expired request is not resumed: the client's own half of the handshake
 * (its `state` and PKCE verifier) is just as stale by then. The page drops the
 * query and becomes a plain sign-in whose `next` is the app's own login, which
 * starts a new request (way-back.server.ts). A client with no such address
 * (Claude) is where they start over.
 */

/** Carries /login's query to the email's sign-in link (auth.server.ts). */
export const LOGIN_QUERY_HEADER = "x-login-query"

/** The longest page query a sign-in link carries; a real authorize request is about 1 KB. */
const MAX_LOGIN_QUERY = 4000

/** The sign-in link's query: the code, and what /login had on its URL. */
export function signInLinkQuery(input: { email: string; code: string; pageQuery?: string | null }): string {
  const query = new URLSearchParams({ email: input.email, code: input.code })
  const page = input.pageQuery ?? ""
  if (page.length > MAX_LOGIN_QUERY) return query.toString()
  for (const [key, value] of new URLSearchParams(page))
    if (key !== "email" && key !== "code") query.append(key, value)
  return query.toString()
}

/** /login's query again, from a sign-in link that didn't work. */
export function withoutCode(search: string | URLSearchParams): string {
  const params = new URLSearchParams(search)
  params.delete("code")
  const query = params.toString()
  return query ? `?${query}` : ""
}

/** Treat the query as expired this long before `exp`, so a request in flight doesn't cross it. */
const EXPIRY_MARGIN_MS = 30_000

/** Our own params on /login; everything else on the URL belongs to the authorize request. */
const LOGIN_PARAMS = ["email", "next"]

/** Whether `search` carries a signed authorize query that has expired (or is about to). */
export function signedQueryExpired(search: string | URLSearchParams, now = Date.now()): boolean {
  const params = new URLSearchParams(search)
  if (!params.has("sig")) return false
  const exp = Number(params.get("exp"))
  return !Number.isFinite(exp) || exp * 1000 - EXPIRY_MARGIN_MS <= now
}

/** `search` without the authorize request: `?email=…&next=…`, or "" when neither is set. `next` replaces its own. */
export function withoutSignedQuery(search: string | URLSearchParams, next?: string | null): string {
  const params = new URLSearchParams(search)
  const kept = new URLSearchParams()
  for (const [key, value] of params) if (LOGIN_PARAMS.includes(key)) kept.append(key, value)
  if (next) kept.set("next", next)
  const query = kept.toString()
  return query ? `?${query}` : ""
}

/**
 * The client a sign-in page's query leads to: the one asking, or the app that
 * `next` goes into (/continue), for someone whose request is gone or never was.
 */
export function destination(search: string | URLSearchParams): { clientId: string | null; redirectUri: string | null } {
  const params = new URLSearchParams(search)
  const [path, query] = (params.get("next") ?? "").split("?")
  const from = params.has("sig") || path !== "/continue" ? params : new URLSearchParams(query)
  return { clientId: from.get("client_id"), redirectUri: from.get("redirect_uri") }
}

/** `href` without what a failed OAuth callback appended to it. */
export function withoutCallbackError(href: string): string {
  const url = new URL(href)
  if (!url.searchParams.has("error")) return href
  url.searchParams.delete("error")
  url.searchParams.delete("error_description")
  return url.href
}

/**
 * Drops an expired authorize query from the current URL, so the client plugin
 * stops attaching it, and leaves `next` as where to go instead. True when it
 * did. Plain `history.replaceState` (keeping
 * React Router's state): a router navigation would land after the auth request
 * that needs the clean URL.
 */
export function dropExpiredSignedQuery(next?: string | null): boolean {
  if (!signedQueryExpired(window.location.search)) return false
  const url = window.location.pathname + withoutSignedQuery(window.location.search, next)
  window.history.replaceState(window.history.state, "", url)
  return true
}
