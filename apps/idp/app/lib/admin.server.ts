import { desc, eq } from "drizzle-orm"

import * as schema from "../db/schema"
import { parseAppMetadata, type AppConfig, type ResourceTypeDecl, unwrapJson as unwrap } from "./metadata"
import type { AppCatalog } from "./scopes.server"
import type { BaseServiceContext } from "./services"

function coerceUriList(v: unknown): string[] {
  const x = unwrap(v)
  return Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []
}

export type ApplicationSummary = {
  clientId: string
  name: string | null
  /** The text of an SVG file, in the column where other clients have the address of theirs. */
  logo: string | null
  color: string | null
  /** Where it gives help: an email or a page. */
  help: string | null
  /** What it is called at other addresses. */
  sites: AppConfig["sites"]
  app: string | null
  allowSignup: boolean
  permissions: string[]
  /** Declared resource types — permission families over instances the app holds. */
  resourceTypes: ResourceTypeDecl[]
  /** Protected resource URIs (e.g. the app's MCP server) — valid `resource` audiences. */
  resources: string[]
  redirectUris: string[]
  /** It says who it is with a URL, instead of registering (mcp-clients.server.ts). */
  documented: boolean
  /** Where back-channel logout tokens go; null when the app registered none. */
  backchannelLogoutUri: string | null
  disabled: boolean
  createdAt: Date
}

/** Every OAuth client: our applications (`app`), and what people connect to them. */
export async function listApplications(ctx: BaseServiceContext): Promise<ApplicationSummary[]> {
  const rows = await ctx.db
    .select({
      clientId: schema.oauthClient.clientId,
      name: schema.oauthClient.name,
      icon: schema.oauthClient.icon,
      metadata: schema.oauthClient.metadata,
      redirectUris: schema.oauthClient.redirectUris,
      clientDiscoveryId: schema.oauthClient.clientDiscoveryId,
      backchannelLogoutUri: schema.oauthClient.backchannelLogoutUri,
      disabled: schema.oauthClient.disabled,
      createdAt: schema.oauthClient.createdAt,
    })
    .from(schema.oauthClient)
    .orderBy(desc(schema.oauthClient.createdAt))

  return rows.map((r) => {
    const meta = parseAppMetadata(unwrap(r.metadata))
    return {
      clientId: r.clientId,
      name: r.name,
      logo: r.icon,
      color: meta.color,
      help: meta.help,
      sites: meta.sites,
      app: meta.app,
      allowSignup: meta.allow_signup,
      permissions: meta.permissions,
      resourceTypes: meta.resource_types,
      resources: meta.resources,
      redirectUris: coerceUriList(r.redirectUris),
      documented: !!r.clientDiscoveryId,
      backchannelLogoutUri: r.backchannelLogoutUri ?? null,
      disabled: !!r.disabled,
      createdAt: r.createdAt ?? new Date(0),
    }
  })
}

export async function getApplication(
  ctx: BaseServiceContext,
  clientId: string,
): Promise<ApplicationSummary | null> {
  const all = await listApplications(ctx)
  return all.find((a) => a.clientId === clientId) ?? null
}

/** The app key an OAuth client is tagged with, or null for an unknown or untagged client. */
export async function appKeyOf(ctx: BaseServiceContext, clientId: string): Promise<string | null> {
  return (await getApplication(ctx, clientId))?.app ?? null
}

/** Find an application by its app key (oauth_client.metadata.app). */
export async function getApplicationByApp(
  ctx: BaseServiceContext,
  app: string,
): Promise<ApplicationSummary | null> {
  const all = await listApplications(ctx)
  return all.find((a) => a.app === app) ?? null
}

/** The two halves of an app's product catalog, as the scope checks read them. */
export function catalogOf(application: ApplicationSummary | null | undefined): AppCatalog {
  return {
    permissions: application?.permissions ?? [],
    resourceTypes: application?.resourceTypes ?? [],
  }
}
