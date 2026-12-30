import { and, eq, isNull } from "drizzle-orm"
import { Resend } from "resend"

import * as schema from "../db/schema"
import { getApplicationByApp } from "./admin.server"
import { registeredApp } from "./consent.server"
import { type EmailApp, inviteEmail, renewalEmail, sender } from "./emails"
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

/** An invitation as whoever renews it sees it. */
export async function getInvitation(ctx: BaseServiceContext, id: string) {
  const { applicationInvitation: table } = schema
  const [row] = await ctx.db
    .select({ email: table.email, app: table.applicationId })
    .from(table)
    .where(eq(table.id, id))
    .limit(1)
  return row ?? null
}

/** An invitation by its link's token, with the name of whoever sent it; null for a key, or no name. */
export async function getInvitationByToken(ctx: BaseServiceContext, token: string) {
  const [row] = await ctx.db
    .select({ invitation: schema.applicationInvitation, invitedBy: schema.user.name })
    .from(schema.applicationInvitation)
    .leftJoin(schema.user, eq(schema.user.id, schema.applicationInvitation.invitedByUserId))
    .where(eq(schema.applicationInvitation.token, token))
    .limit(1)
  return row ? { ...row.invitation, invitedBy: row.invitedBy?.trim() || null } : null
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

async function send(ctx: BaseServiceContext, to: string, app: EmailApp, email: { subject: string; html: string }, log: string) {
  const env = ctx.getAppEnv()
  if (env.APP_ENV !== "production" || !env.RESEND_TOKEN) {
    ctx.logger.info(log)
    return
  }
  const resend = new Resend(env.RESEND_TOKEN)
  await resend.emails.send({ from: sender(env.EMAIL_FROM, app.name), to, ...email })
}

/** An app by its key, as its emails show it. */
async function appFor(ctx: BaseServiceContext, app: string): Promise<EmailApp> {
  const application = await getApplicationByApp(ctx, app)
  return application ? registeredApp(application) : { name: app, color: null, icon: null }
}

export async function sendInviteEmail(
  ctx: BaseServiceContext,
  args: { origin: string; email: string; token: string; app: string },
) {
  const link = `${args.origin}/invite/accept?token=${encodeURIComponent(args.token)}`
  const [app, invitation] = await Promise.all([appFor(ctx, args.app), getInvitationByToken(ctx, args.token)])
  const email = inviteEmail({ app, invitedBy: invitation?.invitedBy ?? null, link })
  await send(ctx, args.email, app, email, `[invite] accept link for ${args.email}: ${link}`)
}

/** Who hears that an invitation needs renewing: whoever sent it, or the app's admins when that was a key. */
export async function whoRenews(
  ctx: BaseServiceContext,
  invitation: { applicationId: string; invitedByUserId: string | null },
): Promise<string[]> {
  const { user, applicationMember: member } = schema
  const rows = invitation.invitedByUserId
    ? await ctx.db.select({ email: user.email }).from(user).where(eq(user.id, invitation.invitedByUserId))
    : await ctx.db
        .select({ email: user.email })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.applicationId, invitation.applicationId), eq(member.role, "admin")))
  return rows.map((row) => row.email)
}

/**
 * Someone with an expired invitation asks for a new one. Nothing changes until
 * whoever invites accepts (routes/invite.renew.tsx), and the new one goes to the
 * invited email, never to whoever is asking: a leaked link gets nothing. Asking
 * again sends nothing more. False when there is nobody to ask.
 */
export async function askForRenewal(ctx: BaseServiceContext, args: { origin: string; token: string }): Promise<boolean> {
  const invitation = await getInvitationByToken(ctx, args.token)
  if (!invitation || invitation.expiresAt.getTime() > Date.now()) return false
  const people = await whoRenews(ctx, invitation)
  if (people.length === 0) return false

  const { applicationInvitation: table } = schema
  const [first] = await ctx.db
    .update(table)
    .set({ renewalRequestedAt: new Date() })
    .where(and(eq(table.id, invitation.id), isNull(table.renewalRequestedAt)))
    .returning({ id: table.id })
  if (!first) return true

  const app = await appFor(ctx, invitation.applicationId)
  const link = `${args.origin}/invite/renew/${invitation.id}`
  const email = renewalEmail({ app, email: invitation.email, link })
  try {
    await Promise.all(people.map((to) => send(ctx, to, app, email, `[invite] renewal link for ${to}: ${link}`)))
  } catch (error) {
    // Nobody heard: let them ask again.
    await ctx.db.update(table).set({ renewalRequestedAt: null }).where(eq(table.id, invitation.id))
    throw error
  }
  return true
}
