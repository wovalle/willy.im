import { BACKCHANNEL_LOGOUT_EVENT } from "@willyim/idp"
import type { BetterAuthPlugin } from "better-auth"
import { createAuthEndpoint } from "better-auth/api"
import { signJWT } from "better-auth/plugins/jwt"
import { z } from "zod"

import type { ILogger } from "./services"

/**
 * Ending someone's access, and telling the apps (OIDC Back-Channel Logout 1.0).
 *
 * Most of it is Better Auth's: the oauth-provider plugin hooks every session
 * delete — sign-out, an admin revoking sessions, the end of an impersonation —
 * revokes the OAuth tokens bound to that session and POSTs a logout token
 * (`sub` + `sid`) to each client that holds one and registered a
 * `backchannel_logout_uri`. Delivery runs on `advanced.backgroundTasks`, which
 * the worker points at `ctx.waitUntil`, so it never holds up the response.
 *
 * Two things it can't do, served here as server-only endpoints (callable as
 * `auth.api.*`, never over HTTP):
 *
 *  - `endUserSessions`: delete all of a user's sessions from outside an HTTP
 *    request (a kit method called with an admin key). Running inside an
 *    endpoint is what lets Better Auth's delete hook fire, so each session's
 *    apps are told exactly as on a normal sign-out.
 *  - `sendLogoutTokens`: tell specific clients a user is out when no session
 *    ended — they were removed from the app, but their IdP session lives on.
 *    The token carries `sub` and no `sid`: every session of theirs in that app.
 *
 * Tokens are signed like ID tokens (same key, same `iss`), so an app that
 * verifies ID tokens verifies these through the same JWKS.
 */

export const LOGOUT_TOKEN_TTL_S = 120
/** One attempt per app (§2.5: the OP should not retransmit), cut off quickly. */
export const LOGOUT_DELIVERY_TIMEOUT_MS = 3_000

export function sessionControl(logger: ILogger) {
  return {
    id: "session-control",
    endpoints: {
      endUserSessions: createAuthEndpoint.serverOnly(
        { method: "POST", body: z.object({ userId: z.string().min(1) }) },
        async (c) => {
          const sessions = await c.context.internalAdapter.listSessions(c.body.userId)
          await c.context.internalAdapter.deleteUserSessions(c.body.userId)
          return c.json({ sessions: sessions.length })
        },
      ),

      sendLogoutTokens: createAuthEndpoint.serverOnly(
        {
          method: "POST",
          body: z.object({ userId: z.string().min(1), clientIds: z.array(z.string().min(1)) }),
        },
        async (c) => {
          const { userId, clientIds } = c.body
          if (!clientIds.length) return c.json({ targets: 0 })
          const clients = (
            await c.context.adapter.findMany<{
              clientId: string
              backchannelLogoutUri?: string | null
              disabled?: boolean | null
            }>({
              model: "oauthClient",
              where: [{ field: "clientId", operator: "in", value: clientIds }],
            })
          ).filter((client) => client.backchannelLogoutUri && !client.disabled)

          const jwtOptions = c.context.getPlugin("jwt")?.options
          const deliver = async (client: (typeof clients)[number]) => {
            const fields = { userId, clientId: client.clientId }
            try {
              const iat = Math.floor(Date.now() / 1000)
              const token = await signJWT(c, {
                options: jwtOptions,
                header: { typ: "logout+jwt" },
                payload: {
                  iss: jwtOptions?.jwt?.issuer ?? c.context.baseURL,
                  aud: client.clientId,
                  sub: userId,
                  iat,
                  exp: iat + LOGOUT_TOKEN_TTL_S,
                  jti: crypto.randomUUID(),
                  events: { [BACKCHANNEL_LOGOUT_EVENT]: {} },
                },
              })
              const res = await fetch(client.backchannelLogoutUri!, {
                method: "POST",
                headers: { "content-type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({ logout_token: token }),
                signal: AbortSignal.timeout(LOGOUT_DELIVERY_TIMEOUT_MS),
                redirect: "error",
              })
              if (res.ok) logger.info("backchannel_logout.delivered", { ...fields, status: res.status })
              else logger.warn("backchannel_logout.rejected", { ...fields, status: res.status })
            } catch (err) {
              logger.warn("backchannel_logout.failed", {
                ...fields,
                error: err instanceof Error ? err.message : String(err),
              })
            }
          }
          await c.context.runInBackgroundOrAwait(Promise.all(clients.map(deliver)))
          return c.json({ targets: clients.length })
        },
      ),
    },
  } satisfies BetterAuthPlugin
}
