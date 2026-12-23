import { eq } from "drizzle-orm"

import * as schema from "../db/schema"
import { parseAppMetadata, unwrapJson } from "./metadata"
import type { BaseServiceContext } from "./services"

/**
 * Sending someone into an app without its authorize request: the request
 * expired, the sign-in link was opened in another browser, or there never was
 * one (an invitation). The app starts a new sign-in, and with a session here
 * that takes them straight in.
 */

/** The callback `createAuthRoute` (@willyim/idp) serves, next to its login. */
const CALLBACK = /\/auth\/callback$/

const isLocal = (url: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)

const webUrl = (raw: unknown): URL | null => {
  if (typeof raw !== "string" || !URL.canParse(raw)) return null
  const url = new URL(raw)
  return url.protocol === "https:" || (url.protocol === "http:" && isLocal(url)) ? url : null
}

/**
 * Where the app behind `clientId` starts a sign-in: its `/auth/login` when it
 * registered @willyim/idp's callback, else its home page. On the host of
 * `redirectUri` when that one is registered, for an app that lives on several.
 *
 * Null for a client that isn't one of our applications. Anyone can register an
 * OAuth client here (Claude does), so following theirs would be an open redirect.
 */
export async function appStartUrl(
  ctx: BaseServiceContext,
  clientId: string | null,
  redirectUri: string | null = null,
): Promise<string | null> {
  if (!clientId) return null
  const [client] = await ctx.db
    .select({ metadata: schema.oauthClient.metadata, redirectUris: schema.oauthClient.redirectUris })
    .from(schema.oauthClient)
    .where(eq(schema.oauthClient.clientId, clientId))
    .limit(1)
  if (!client || !parseAppMetadata(client.metadata).app) return null

  const registered = unwrapJson(client.redirectUris)
  if (!Array.isArray(registered)) return null
  const urls = registered.map(webUrl).filter((url) => url !== null)
  const url =
    (redirectUri && registered.includes(redirectUri) ? webUrl(redirectUri) : null) ??
    urls.find((candidate) => !isLocal(candidate)) ??
    urls[0]
  if (!url) return null
  return CALLBACK.test(url.pathname)
    ? `${url.origin}${url.pathname.replace(/callback$/, "login")}`
    : `${url.origin}/`
}

/**
 * The path on this origin that sends someone to `appStartUrl` (routes/continue.ts),
 * or null when there is none. A path, because `?next=` and Better Auth's
 * `callbackURL` take nothing else.
 */
export async function wayBack(
  ctx: BaseServiceContext,
  clientId: string | null,
  redirectUri: string | null = null,
): Promise<string | null> {
  if (!clientId || !(await appStartUrl(ctx, clientId, redirectUri))) return null
  const query = new URLSearchParams({ client_id: clientId })
  if (redirectUri) query.set("redirect_uri", redirectUri)
  return `/continue?${query}`
}
