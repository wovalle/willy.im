import { eq } from "drizzle-orm"

import * as schema from "../db/schema"
import { listApplications } from "./admin.server"
import { BRAND } from "./brand"
import { idpAudiences } from "./claims.server"
import { clientDisplayName, clientHost, hostOf, UNNAMED_CLIENT } from "./client-display"
import { parseAppMetadata, unwrapJson } from "./metadata"
import { destination } from "./oauth-query"
import type { BaseServiceContext } from "./services"

/** What the sign-in pages say about the client someone is on the way to. */
export type ConsentClient = {
  /** The headline: the registered name, or a readable fallback — never the client_id. */
  name: string
  /** Where the user will be sent back to, shown under the name; null when it adds nothing. */
  host: string | null
  /** The registered logo, https only. */
  icon: string | null
  /** Its door. */
  color: string | null
  /** False for a client_id nobody registered. */
  known: boolean
  /** One of our applications, not a client that registered itself (Claude). */
  own: boolean
}

export const httpsOnly = (url: string | null | undefined) => {
  try {
    return url && new URL(url).protocol === "https:" ? url : null
  } catch {
    return null
  }
}

/** A redirect as registered; on this computer any port will do (RFC 8252 §7.3), so without it. */
const registeredForm = (uri: string) => uri.replace(/^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])):\d+/, "$1")

/**
 * The client a consent request is for, by the `client_id` the plugin put on the
 * consent URL. Only public registration data is read — the same the plugin's
 * public-client endpoint exposes — so an unknown or forged id is just "An
 * application", not an error.
 */
export async function consentClient(
  ctx: BaseServiceContext,
  clientId: string | null,
  redirectUri: string | null,
): Promise<ConsentClient> {
  const [row] = clientId
    ? await ctx.db
        .select({
          name: schema.oauthClient.name,
          uri: schema.oauthClient.uri,
          icon: schema.oauthClient.icon,
          redirectUris: schema.oauthClient.redirectUris,
          metadata: schema.oauthClient.metadata,
        })
        .from(schema.oauthClient)
        .where(eq(schema.oauthClient.clientId, clientId))
        .limit(1)
    : []
  if (!row) return { name: UNNAMED_CLIENT, host: null, icon: null, color: null, known: false, own: false }

  const raw = unwrapJson(row.redirectUris)
  const redirectUris = Array.isArray(raw) ? raw.filter((u): u is string => typeof u === "string") : []
  const client = { name: row.name, uri: row.uri, redirectUris }
  // The redirect this request will actually use, when it is one the client
  // registered (the plugin already checked; this keeps the page honest anyway).
  const registered = redirectUri && redirectUris.some((uri) => registeredForm(uri) === registeredForm(redirectUri))
  const host = (registered ? hostOf(redirectUri) : null) ?? clientHost(client)
  const meta = parseAppMetadata(row.metadata)
  // Ink lives in Bender, at its own address: there it is Ink.
  const look = meta.sites.find((site) => site.host === host) ?? { name: null, icon: row.icon, color: meta.color }
  const name = look.name ?? clientDisplayName(client)
  return { name, host: host === name ? null : host, icon: httpsOnly(look.icon), color: look.color, known: true, own: !!meta.app }
}

/** The app of ours that a sign-in page's query leads to; null when it leads to none. */
export async function destinationApp(
  ctx: BaseServiceContext,
  search: string | URLSearchParams,
): Promise<ConsentClient | null> {
  const { clientId, redirectUri } = destination(search)
  const client = await consentClient(ctx, clientId, redirectUri)
  return client.own ? client : null
}

/** Whether this person has let any app in before: the first time, there is more to explain. */
export async function hasConsented(ctx: BaseServiceContext, userId: string): Promise<boolean> {
  const [consent] = await ctx.db
    .select({ id: schema.oauthConsent.id })
    .from(schema.oauthConsent)
    .where(eq(schema.oauthConsent.userId, userId))
    .limit(1)
  return !!consent
}

/** An app as the door shows it. */
export type Look = Pick<ConsentClient, "name" | "icon" | "color">

/**
 * The apps a consent request opens up to the client: whoever owns each
 * `resource` it asks a token for (RFC 8707). That token carries the person's own
 * permissions there (claims.server.ts), so this is what Claude is really asking
 * for. An app asking for its own resource opens nothing new.
 */
export async function openedApps(
  ctx: BaseServiceContext,
  clientId: string | null,
  resources: string[],
): Promise<Look[]> {
  if (resources.length === 0) return []
  const applications = (await listApplications(ctx)).filter((a) => a.app)
  const own = applications.find((a) => a.clientId === clientId)?.app
  const idp = idpAudiences(ctx.getAppEnv)
  const opened = resources.flatMap((resource): Look[] => {
    if (idp.includes(resource)) return [{ name: BRAND, icon: null, color: null }]
    const owner = applications.find((a) => a.resources.includes(resource))
    if (!owner) return [{ name: hostOf(resource) ?? resource, icon: null, color: null }]
    if (owner.app === own) return []
    return [{ name: clientDisplayName(owner), icon: httpsOnly(owner.icon), color: owner.color }]
  })
  return [...new Map(opened.map((app) => [app.name, app])).values()]
}
