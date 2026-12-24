import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { createApp, type ContextInput, type Limiter } from "@willyim/kit"
import { toMcpServer } from "@willyim/kit/mcp"

import type { AppContext } from "./context"
import { auditTrail, humanIdOf } from "./lib/audit.server"
import type { AuthService } from "./lib/auth.server"
import { BRAND } from "./lib/brand"
import { principalFrom } from "./lib/caller.server"
import { appRbac } from "./lib/permissions"
import type { ResourceLister } from "./lib/resources.server"
import type { BaseServiceContext } from "./lib/services"
import { app_tokens } from "./services/app-tokens"
import { audit } from "./services/audit"
import { applications, catalog } from "./services/applications"
import { clients } from "./services/clients"
import { identities } from "./services/identities"
import { admin_keys, management_keys } from "./services/keys"
import { invitations, members } from "./services/members"
import { user_keys } from "./services/user-keys"
import { users } from "./services/users"
import { workspace_members, workspaces } from "./services/workspaces"

/**
 * The IdP as one @willyim/kit app: every management capability is a method,
 * and the console, the HTTP API (`/api/<service>.<method>`, and
 * `/apps/<app>/api/...` inside one app), the SDK and MCP all call the same one.
 *
 * The tenant is the app key: `app.context(principal, "acme", deps)`. IdP-level
 * work (applications, users, admin keys, identity linking) runs in the null
 * tenant, where only superadmins (`"*"`) hold anything. Better Auth (OIDC,
 * passkeys, login, consent) stays outside.
 */

/** What every surface hands `app.context` besides the principal and tenant. */
export type KitDeps = {
  base: BaseServiceContext
  auth: AuthService
  /** Asks an app which instances of a declared resource type it holds. */
  resources: ResourceLister
  request: Request
  /**
   * The request's rate limit bindings (wrangler.jsonc). Every call to a method
   * from outside (/api, /mcp) spends one of KIT_LIMIT, per key or person; the
   * console calls them directly and spends nothing.
   */
  rateLimits: { KIT_LIMIT: Limiter }
}

const context = ({ principal, tenantId }: ContextInput, deps: KitDeps) => ({
  db: deps.base.db,
  logger: deps.base.logger,
  getAppEnv: deps.base.getAppEnv,
  betterAuth: deps.auth,
  resources: deps.resources,
  /** The app key. App methods exist only inside a tenant (services/io.ts), so it is never "" there. */
  app: tenantId ?? "",
  /** The human behind the call ("user:<id>"); null for keys. */
  userId: humanIdOf(principal?.id),
  /** The management key behind the call ("adminkey:<id>" / "apikey:<id>"); null for humans. */
  keyId: principal && !principal.id.startsWith("user:") ? principal.id.split(":")[1] : null,
  /** The audit trail, bound to this caller and app once: methods only say what happened. */
  audit: auditTrail(deps.base, principal, tenantId),
  /** Impersonation needs the admin's own Better Auth session. */
  headers: deps.request.headers,
  /** Invite links point back at the host that served the request. */
  origin: new URL(deps.request.url).origin,
  rateLimits: deps.rateLimits,
})

const services = {
  user_keys,
  members,
  invitations,
  workspaces,
  workspace_members,
  management_keys,
  admin_keys,
  app_tokens,
  identities,
  applications,
  catalog,
  clients,
  users,
  audit,
}

export const app = createApp({
  name: "idp",
  description:
    `${BRAND}, the identity provider: applications, their members, workspaces and keys, linked identities and the audit trail.`,
  auth: appRbac,
  context,
  services,
  discovery: {
    anonymous: "none",
    auth: {
      instructions:
        "Send `Authorization: Bearer <wim_ key>`: an IdP admin key, or a key scoped to one app minted in the console.",
    },
  },
})

declare module "@willyim/kit" {
  interface Register {
    auth: typeof appRbac
    context: typeof context
    services: typeof services
  }
}

/** The dependencies of a request's context, from what the worker set on it. */
export const depsOf = (c: AppContext, request: Request): KitDeps => ({
  base: c,
  auth: c.services.auth,
  resources: c.services.resources,
  request,
  rateLimits: { KIT_LIMIT: c.cloudflare.env.KIT_LIMIT },
})

/** The context of one request, in `tenant` (an app key, or null for the IdP level). */
export async function requestContext(c: AppContext, request: Request, tenant: string | null) {
  return app.context(await principalFrom(request, c, c.services.auth), tenant, depsOf(c, request))
}

/** `/apps/<app>/` in front of the API or its documents: the app is the tenant. */
const APP_PREFIX = /^\/apps\/([^/]+)(?=\/(?:api\/|openapi\.json$|llms\.txt$))/
/** The IdP-level API and its documents. */
const IDP_PATH = /^\/(?:api\/[a-z_]+\.[a-z_]+|openapi\.json|llms\.txt)$/

/**
 * kit's generated HTTP API, from the registry:
 *
 *   POST /apps/<app>/api/<service>.<method>   an app's methods, in that app
 *   POST /api/<service>.<method>              IdP-level methods
 *   GET  [/apps/<app>]/openapi.json, /llms.txt  what this caller may call there
 *
 * Bearer only: a cookie never reaches it, so no cross-site form can call it as
 * the signed-in admin; the console calls the same methods in process. Null for
 * any other path, so React Router takes it.
 */
export async function serveApi(c: AppContext, request: Request): Promise<Response | null> {
  const { pathname } = new URL(request.url)
  const scoped = APP_PREFIX.exec(pathname)
  if (!scoped && !IDP_PATH.test(pathname)) return null
  const principal = request.headers.has("authorization")
    ? await principalFrom(request, c, c.services.auth)
    : null
  try {
    // An app the principal holds nothing in is a 404 here, before any method is looked up.
    const ctx = await app.context(principal, scoped ? decodeURIComponent(scoped[1]) : null, depsOf(c, request))
    return await app.handle(request, ctx, { basePath: scoped?.[0] })
  } catch (e) {
    if (e instanceof Response) return e
    throw e
  }
}

/** `/mcp` (IdP-level tools) or `/mcp/<app>` (one app's tools). */
const MCP_PATH = /^\/mcp(?:\/([^/]+))?\/?$/

/**
 * MCP for agents: the same methods as tools (`<service>_<method>`), filtered to
 * what the key may call where it is — `/mcp` lists the IdP-level ones (an admin
 * key), `/mcp/<app>` one app's (an admin key, or a `wim_` key scoped to that
 * app). Stateless Streamable HTTP, one server per request. Bearer only, like
 * the HTTP API; no key is a 401 before kit is reached. Null for any other path.
 */
export async function serveMcp(c: AppContext, request: Request): Promise<Response | null> {
  const match = MCP_PATH.exec(new URL(request.url).pathname)
  if (!match) return null
  const principal = request.headers.has("authorization")
    ? await principalFrom(request, c, c.services.auth)
    : null
  if (!principal)
    return Response.json(
      { error: "Send `Authorization: Bearer <wim_ key>`." },
      { status: 401, headers: { "www-authenticate": "Bearer" } },
    )
  try {
    const tenant = match[1] ? decodeURIComponent(match[1]) : null
    const ctx = await app.context(principal, tenant, depsOf(c, request))
    const server = toMcpServer(app, ctx, {
      instructions: `${BRAND}, the identity provider${tenant ? `, app "${tenant}"` : " (IdP level)"}: the tools this key may call here.`,
    })
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    return await transport.handleRequest(request)
  } catch (e) {
    if (e instanceof Response) return e
    throw e
  }
}
