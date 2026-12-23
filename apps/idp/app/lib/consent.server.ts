import { eq } from "drizzle-orm"

import * as schema from "../db/schema"
import { listApplications } from "./admin.server"
import { BRAND } from "./brand"
import { idpAudiences } from "./claims.server"
import { clientDisplayName, clientHost, hostOf, UNNAMED_CLIENT } from "./client-display"
import { unwrapJson } from "./metadata"
import type { BaseServiceContext } from "./services"

/** What the consent screen says about the client asking for access. */
export type ConsentClient = {
  /** The headline: the registered name, or a readable fallback — never the client_id. */
  name: string
  /** Where the user will be sent back to, shown under the name; null when it adds nothing. */
  host: string | null
  /** The registered logo, https only. */
  icon: string | null
}

const httpsOnly = (url: string | null | undefined) => {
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
        })
        .from(schema.oauthClient)
        .where(eq(schema.oauthClient.clientId, clientId))
        .limit(1)
    : []
  if (!row) return { name: UNNAMED_CLIENT, host: null, icon: null }

  const raw = unwrapJson(row.redirectUris)
  const redirectUris = Array.isArray(raw) ? raw.filter((u): u is string => typeof u === "string") : []
  const client = { name: row.name, uri: row.uri, redirectUris }
  const name = clientDisplayName(client)
  // The redirect this request will actually use, when it is one the client
  // registered (the plugin already checked; this keeps the page honest anyway).
  const registered = redirectUri && redirectUris.some((uri) => registeredForm(uri) === registeredForm(redirectUri))
  const host = (registered ? hostOf(redirectUri) : null) ?? clientHost(client)
  return { name, host: host === name ? null : host, icon: httpsOnly(row.icon) }
}

/**
 * The apps a consent request opens up to the client, by name: whoever owns each
 * `resource` it asks a token for (RFC 8707). That token carries the person's own
 * permissions there (claims.server.ts), so this is what Claude is really asking
 * for. An app asking for its own resource opens nothing new.
 */
export async function openedApps(
  ctx: BaseServiceContext,
  clientId: string | null,
  resources: string[],
): Promise<string[]> {
  if (resources.length === 0) return []
  const applications = (await listApplications(ctx)).filter((a) => a.app)
  const own = applications.find((a) => a.clientId === clientId)?.app
  const idp = idpAudiences(ctx.getAppEnv)
  const names = resources.flatMap((resource) => {
    if (idp.includes(resource)) return [BRAND]
    const owner = applications.find((a) => a.resources.includes(resource))
    if (!owner) return [hostOf(resource) ?? resource]
    return owner.app === own ? [] : [clientDisplayName(owner)]
  })
  return [...new Set(names)]
}
