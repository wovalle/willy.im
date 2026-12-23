import { declareService, fail, method } from "@willyim/kit"
import { and, count, countDistinct, gt, inArray, isNull, max } from "drizzle-orm"

import * as schema from "../db/schema"
import { listApplications } from "../lib/admin.server"
import { clientHost, hostOf } from "../lib/client-display"
import { io } from "./io"

const token = schema.oauthRefreshToken

/**
 * The programs people connect to the apps (Claude, Claude Code…): the OAuth
 * clients that are no application. They introduce themselves
 * (lib/mcp-clients.server.ts), so nobody registers one; what is left to do here
 * is see them and delete the ones that are no longer used.
 */
export const clients = declareService((ctx) => {
  const connected = async () => (await listApplications(ctx)).filter((c) => !c.app)

  return {
    list: method(
      {
        summary: "List the programs people connected to the apps, like Claude, last used first",
        description:
          "`connections` counts the ones that still work. A client with 0 can be deleted without anyone noticing.",
        permission: "*",
        hints: { readOnly: true },
        ...io("clients.list"),
      },
      async () => {
        // A connection holds one refresh token at a time: each use trades it for the next.
        const works = and(isNull(token.revoked), gt(token.expiresAt, new Date()))
        const [all, live, used] = await Promise.all([
          connected(),
          ctx.db
            .select({ clientId: token.clientId, people: countDistinct(token.userId), connections: count() })
            .from(token)
            .where(works)
            .groupBy(token.clientId),
          ctx.db
            .select({ clientId: token.clientId, at: max(token.createdAt) })
            .from(token)
            .groupBy(token.clientId),
        ])
        const liveBy = new Map(live.map((l) => [l.clientId, l]))
        const usedBy = new Map(used.map((u) => [u.clientId, u.at]))
        const clients = all.map((c) => ({
          clientId: c.clientId,
          name: c.name,
          // Its document is read there, so that host is proven; the rest is what it says.
          host: c.documented ? hostOf(c.clientId) : clientHost(c),
          source: c.documented ? ("document" as const) : ("registration" as const),
          people: liveBy.get(c.clientId)?.people ?? 0,
          connections: liveBy.get(c.clientId)?.connections ?? 0,
          lastUsedAt: usedBy.get(c.clientId)?.toISOString() ?? null,
          createdAt: c.createdAt.toISOString(),
        }))
        const seen = (c: (typeof clients)[number]) => c.lastUsedAt ?? c.createdAt
        return { clients: clients.sort((a, b) => seen(b).localeCompare(seen(a))) }
      },
    ),

    delete: method(
      {
        summary: "Delete programs people connected, with their connections",
        description:
          "Every connection of theirs that still works has to sign in again (see `connections` in the list). 404 when one isn't there or is an application, and then nothing is deleted.",
        permission: "*",
        hints: { destructive: true },
        ...io("clients.delete"),
      },
      async ({ clientIds }) => {
        const wanted = [...new Set(clientIds)]
        const known = new Set((await connected()).map((c) => c.clientId))
        const missing = wanted.find((id) => !known.has(id))
        if (missing) fail(404, `No connected client ${missing}.`)
        await ctx.db.delete(schema.oauthClient).where(inArray(schema.oauthClient.clientId, wanted))
        await ctx.audit.record({ table: "oauth_client", operation: "delete", before: { clientIds: wanted } })
        return { deleted: wanted.length }
      },
    ),
  }
})
