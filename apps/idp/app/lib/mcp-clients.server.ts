import { cimd } from "@better-auth/cimd"
import type { BetterAuthPlugin } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"

import { hashClientSecret } from "./client-secret.server"
import { getAppEnv } from "./env"

/** idp.willy.im → willy.im */
const zoneOf = (host: string) => host.split(".").slice(-2).join(".")

/**
 * Clients that say who they are with a URL: the `client_id` is the address of a
 * document the client publishes (Client ID Metadata Documents), so every
 * connection of the same program is the same client. Claude is one row and
 * Claude Code another, however many people connect them to however many apps.
 * Clients that don't publish one still register themselves, once per connection.
 *
 * One instance for the whole isolate: it keeps the documents it read and how
 * often it may ask for them, and the auth service is built per request.
 */
export const clientDocuments = cimd({
  metadataProfile: "mcp-2026-07-28",
  metadataStaleIfError: "24h",
  // A Worker's fetch only reaches public addresses, and the plugin asks for no redirects.
  fetchClientMetadataResource: (input, init) => fetch(input, init),
  // Except in the Worker's own zones, where it goes straight to the origin.
  isMetadataDocumentUrlAllowed: (clientId) => {
    const env = getAppEnv()
    const ours = [new URL(env.BETTER_AUTH_URL).hostname, ...env.IDP_EXTRA_DOMAINS.split(",")]
    const zone = zoneOf(new URL(clientId).hostname)
    return !ours.some((host) => zoneOf(host.trim().toLowerCase()) === zone)
  },
})

const invalidGrant = () =>
  new APIError("BAD_REQUEST", { error: "invalid_grant", error_description: "invalid refresh token" })

type RefreshToken = {
  clientId: string
  revoked?: Date | null
  authorizationCodeId?: string | null
}

/**
 * A refresh token used twice may be stolen, so what came from it ends (OAuth 2.1
 * §4.3.1). Better Auth ends everything that person has with that client. With one
 * client for all of Claude, that is every app they ever connected, so this ends
 * only the connection the token belongs to: whatever came from the same
 * authorization code.
 */
export const oneGrantAtATime = {
  id: "one-grant-at-a-time",
  hooks: {
    before: [
      {
        matcher: ({ path, body }) =>
          (path === "/oauth2/token" && body?.grant_type === "refresh_token") || path === "/oauth2/revoke",
        handler: createAuthMiddleware(async (ctx) => {
          const token = ctx.path === "/oauth2/revoke" ? ctx.body?.token : ctx.body?.refresh_token
          if (typeof token !== "string") return
          const { adapter } = ctx.context
          const used = await adapter.findOne<RefreshToken>({
            model: "oauthRefreshToken",
            // Tokens are stored like client secrets: the plugin has one default hasher.
            where: [{ field: "token", value: await hashClientSecret(token) }],
          })
          if (!used?.revoked || !used.authorizationCodeId || used.clientId !== ctx.body.client_id) return
          const where = [{ field: "authorizationCodeId", value: used.authorizationCodeId }]
          await adapter.deleteMany({ model: "oauthAccessToken", where })
          await adapter.deleteMany({ model: "oauthRefreshToken", where })
          throw invalidGrant()
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin
