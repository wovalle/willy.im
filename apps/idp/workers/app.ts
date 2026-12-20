import * as Sentry from "@sentry/cloudflare"
import { createRequestHandler, RouterContextProvider } from "react-router"

import { appContext } from "../app/context"
import { serveApi, serveMcp } from "../app/kit.server"
import { getAppEnv } from "../app/lib/env"
import { createAuthService } from "../app/lib/auth.server"
import { signInRateLimited } from "../app/lib/sign-in-limits.server"
import { createBaseContext } from "../app/lib/services"
import { sentryOptions } from "../app/lib/error-reporting.server"
import { trackRequest } from "../app/lib/luchy.server"
import { createResourceLister } from "../app/lib/resources.server"

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
)

const handler = {
  async fetch(request, env, ctx) {
    const started = Date.now()
    const url = new URL(request.url)
    const requestId = crypto.randomUUID().slice(0, 8)

    // Before anything reads the database: a refused sign-in costs nothing.
    const limited = await signInRateLimited(request, env)
    if (limited) return limited

    const baseCtx = createBaseContext(env.db, { requestId })
    baseCtx.logger.debug("request.start", {
      method: request.method,
      path: url.pathname,
      // surface whether a session cookie is even present (helps debug auth)
      hasSessionCookie: /better-auth\.session_token=/.test(request.headers.get("cookie") ?? ""),
    })

    // Host-aware: a request on a vanity IdP domain (IDP_EXTRA_DOMAINS)
    // gets that host as issuer/cookies/passkey RP.
    const auth = createAuthService(baseCtx, request.url, { waitUntil: (p) => ctx.waitUntil(p) })
    // Listing tokens are signed for the canonical issuer regardless of which
    // vanity host served the request: an app verifies `iss` against one value.
    const resources = createResourceLister({
      auth,
      issuer: `${new URL(getAppEnv("BETTER_AUTH_URL")).origin}/auth`,
      logger: baseCtx.logger,
    })

    try {
      const appCtx = { cloudflare: { env, ctx }, ...baseCtx, services: { auth, resources } }
      // kit's generated API (/api/<service>.<method>, /apps/<app>/api/…) and MCP
      // (/mcp, /mcp/<app>) first; everything else is React Router's.
      const context = new RouterContextProvider()
      context.set(appContext, appCtx)
      // Analytics (Luchy) wraps the whole dispatch so API and MCP mutations
      // are events too, and the root loader's `getLuchy` finds its state.
      const response = await trackRequest(
        request,
        context,
        async () =>
          (await serveApi(appCtx, request)) ??
          (await serveMcp(appCtx, request)) ??
          (await requestHandler(request, context)),
      )
      baseCtx.logger.debug("request.end", {
        method: request.method,
        path: url.pathname,
        status: response.status,
        location: response.headers.get("location") ?? undefined,
        ms: Date.now() - started,
      })
      return response
    } catch (err) {
      baseCtx.logger.error("request.error", {
        method: request.method,
        path: url.pathname,
        ms: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      })
      throw err
    }
  },
} satisfies ExportedHandler<Env>

// GlitchTip (app/lib/error-reporting.server.ts). withSentry reports whatever
// escapes `fetch` and holds the per-request scope that Better Auth's and React
// Router's error hooks report into. The release is the Worker version
// (CF_VERSION_METADATA in wrangler.jsonc), so an issue names the deploy that
// introduced it.
export default Sentry.withSentry(() => sentryOptions(getAppEnv()), handler)
