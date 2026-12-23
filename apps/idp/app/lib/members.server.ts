import { eq } from "drizzle-orm"
import { Resend } from "resend"

import * as schema from "../db/schema"
import { getApplicationByApp } from "./admin.server"
import { clientDisplayName } from "./client-display"
import { inviteEmail } from "./emails"
import type { BaseServiceContext } from "./services"

/** Normalize an email for storage and matching (the invite↔user join key). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Look up a user by (normalized) email, or null. */
export async function resolveUserByEmail(ctx: BaseServiceContext, email: string) {
  const [u] = await ctx.db
    .select({ id: schema.user.id, email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.email, normalizeEmail(email)))
    .limit(1)
  return u ?? null
}

/** Look up an invitation by its accept-link token (for the branded landing). */
export async function getInvitationByToken(ctx: BaseServiceContext, token: string) {
  const [inv] = await ctx.db
    .select()
    .from(schema.applicationInvitation)
    .where(eq(schema.applicationInvitation.token, token))
    .limit(1)
  return inv ?? null
}

/**
 * The canonical INVITED → MEMBER conversion. Called on every new session: any
 * pending invitation whose email matches the (verified) signed-in user becomes
 * an application_member, and the invitation row is deleted. Idempotent.
 */
export async function claimInvitationsForUser(
  ctx: BaseServiceContext,
  user: { id: string; email: string },
): Promise<void> {
  const email = normalizeEmail(user.email)
  const invites = await ctx.db
    .select()
    .from(schema.applicationInvitation)
    .where(eq(schema.applicationInvitation.email, email))
  if (invites.length === 0) return

  const now = Date.now()
  for (const inv of invites) {
    // Expired invites are dropped, not honored.
    if (inv.expiresAt.getTime() < now) {
      await ctx.db
        .delete(schema.applicationInvitation)
        .where(eq(schema.applicationInvitation.id, inv.id))
      continue
    }
    await ctx.db
      .insert(schema.applicationMember)
      .values({
        applicationId: inv.applicationId,
        userId: user.id,
        role: inv.role,
        permissions: inv.permissions ?? [],
        productPermissions: inv.productPermissions ?? [],
      })
      .onConflictDoNothing()
    await ctx.db
      .delete(schema.applicationInvitation)
      .where(eq(schema.applicationInvitation.id, inv.id))
  }
  ctx.logger.info("invites.claimed", { userId: user.id, count: invites.length })
}

export async function sendInviteEmail(
  ctx: BaseServiceContext,
  args: { origin: string; email: string; token: string; app: string },
) {
  const env = ctx.getAppEnv()
  const link = `${args.origin}/invite/accept?token=${encodeURIComponent(args.token)}`
  // By the name people know it by, not its key.
  const application = await getApplicationByApp(ctx, args.app)
  const { subject, html } = inviteEmail({ app: application ? clientDisplayName(application) : args.app, link })

  if (env.APP_ENV !== "production" || !env.RESEND_TOKEN) {
    ctx.logger.info(`[invite] accept link for ${args.email}: ${link}`)
    return
  }

  const resend = new Resend(env.RESEND_TOKEN)
  await resend.emails.send({ from: env.EMAIL_FROM, to: args.email, subject, html })
}
