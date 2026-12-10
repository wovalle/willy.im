import { and, eq } from "drizzle-orm"

import * as schema from "../db/schema"
import type { DrizzleClient } from "../db/drizzle"
import type { auditTrail } from "./audit.server"

export type WorkspaceRole = "owner" | "admin" | "member"

type Workspace = { id: string; slug: string }

/** The workspace if it belongs to `app`; another app's is as missing as none. */
export async function workspaceInApp(
  db: DrizzleClient,
  app: string,
  workspaceId: string,
): Promise<Workspace | null> {
  const [row] = await db
    .select({ id: schema.organization.id, slug: schema.organization.slug })
    .from(schema.organization)
    .where(and(eq(schema.organization.id, workspaceId), eq(schema.organization.applicationId, app)))
    .limit(1)
  return row ?? null
}

/**
 * Put a user in a workspace with a role, or change their role there. One
 * membership however often it runs: the `member` table has no unique index,
 * so it reads first. Audited when the context carries an audit trail (a
 * method call); claiming an invitation at sign-in has none.
 */
export async function setWorkspaceMembership(
  ctx: { db: DrizzleClient; audit?: ReturnType<typeof auditTrail> },
  { workspace, userId, role }: { workspace: Workspace; userId: string; role: WorkspaceRole },
): Promise<void> {
  const [existing] = await ctx.db
    .select({ id: schema.member.id, role: schema.member.role })
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, workspace.id), eq(schema.member.userId, userId)))
    .limit(1)

  if (!existing) {
    const id = crypto.randomUUID()
    await ctx.db
      .insert(schema.member)
      .values({ id, organizationId: workspace.id, userId, role, createdAt: new Date() })
    await ctx.audit?.record({
      table: "member",
      operation: "create",
      rowId: id,
      after: { workspace: workspace.slug, userId, role },
    })
    return
  }

  if (existing.role === role) return
  await ctx.db.update(schema.member).set({ role }).where(eq(schema.member.id, existing.id))
  await ctx.audit?.record({
    table: "member",
    operation: "update",
    rowId: existing.id,
    before: { role: existing.role },
    after: { role },
  })
}
