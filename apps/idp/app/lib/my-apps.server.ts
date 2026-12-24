import { eq } from "drizzle-orm"

import * as schema from "../db/schema"
import { listApplications } from "./admin.server"
import { clientDisplayName, hostOf } from "./client-display"
import type { Look } from "./consent.server"
import { logoSrc } from "./logo"
import type { BaseServiceContext } from "./services"

export type MyApp = Look & { href: string }

const into = (clientId: string, redirectUri?: string) =>
  `/continue?${new URLSearchParams({ client_id: clientId, ...(redirectUri && { redirect_uri: redirectUri }) })}`

/**
 * The apps a person can enter: the ones they are a member of, and the ones they
 * have been in. An app with another name at another address is there under each;
 * someone who only passed through sees those names, not the app behind them.
 */
export async function appsOf(ctx: BaseServiceContext, userId: string): Promise<MyApp[]> {
  const [applications, members, consents] = await Promise.all([
    listApplications(ctx),
    ctx.db
      .select({ app: schema.applicationMember.applicationId })
      .from(schema.applicationMember)
      .where(eq(schema.applicationMember.userId, userId)),
    ctx.db
      .select({ clientId: schema.oauthConsent.clientId })
      .from(schema.oauthConsent)
      .where(eq(schema.oauthConsent.userId, userId)),
  ])
  return applications
    .flatMap((application): MyApp[] => {
      const { app, clientId, color, disabled, redirectUris } = application
      const member = members.some((m) => m.app === app)
      if (!app || disabled || !(member || consents.some((c) => c.clientId === clientId))) return []
      const sites = application.sites.flatMap(({ host, name, logo, color }) => {
        const redirectUri = redirectUris.find((uri) => hostOf(uri) === host)
        return redirectUri ? [{ name, logo: logoSrc(logo), color, href: into(clientId, redirectUri) }] : []
      })
      if (sites.length && !member) return sites
      const name = clientDisplayName(application)
      return [{ name, logo: logoSrc(application.logo), color, href: into(clientId) }, ...sites]
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
