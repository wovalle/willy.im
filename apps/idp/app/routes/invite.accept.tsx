import { Link, redirect } from "react-router"

import type { Route } from "./+types/invite.accept"
import { getApplicationByApp } from "~/lib/admin.server"
import { pageTitle } from "~/lib/brand"
import { langOf } from "~/lib/lang"
import { loginCopy } from "~/lib/login-copy"
import { claimInvitationsForUser, getInvitationByToken } from "~/lib/members.server"
import { trackServerEvent } from "~/lib/luchy.server"
import { wayBack } from "~/lib/way-back.server"
import { Doorway } from "~/components/doorway"
import { Button } from "~/components/ui/button"
import { appContext } from "~/context"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].inviteTitle)
}

/** Where an invitation's link lands: in the app, or at its door with their email filled in. */
export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const token = new URL(request.url).searchParams.get("token") ?? ""
  const invite = token ? await getInvitationByToken(context, token) : null

  const lang = langOf(request)
  if (!invite) return { lang, state: "invalid" as const }
  if (invite.expiresAt.getTime() < Date.now()) return { lang, state: "expired" as const }

  const session = await context.services.auth.api.getSession({ headers: request.headers })
  const application = await getApplicationByApp(context, invite.applicationId)
  // Into the app that invited them, or the console when it has no address.
  const next = (await wayBack(context, application?.clientId ?? null)) ?? "/"

  // Already signed in as the invited email: claim now and go in.
  if (session && session.user.email.toLowerCase() === invite.email) {
    await claimInvitationsForUser(context, session.user)
    // Invitation acceptance is a GET side effect, so the Luchy middleware
    // never sees it — the one event emitted by hand.
    context.cloudflare.ctx.waitUntil(
      trackServerEvent(
        context,
        {
          name: "invite/accept:claim",
          pathname: "/invite/accept",
          hostname: new URL(request.url).hostname,
          userAgent: request.headers.get("user-agent") ?? undefined,
          payload: { app: invite.applicationId },
        },
        { user: session.user.id, actor: session.session.impersonatedBy ?? undefined },
      ),
    )
    throw redirect(next)
  }

  // Signing in claims the invitation (auth.server.ts), so there is nothing to accept here.
  throw redirect(`/login?${new URLSearchParams({ email: invite.email, next, invite: token })}`)
}

export default function InviteAccept({ loaderData }: Route.ComponentProps) {
  const { lang, state } = loaderData
  const t = loginCopy[lang]
  return (
    <Doorway lang={lang} app={null} pose="stop" says={state === "expired" ? t.inviteExpired : t.inviteInvalid} refuses>
      <Button
        variant="outline"
        className="h-11 w-full text-base"
        nativeButton={false}
        render={<Link to="/login">{t.enter(null)}</Link>}
      />
    </Doorway>
  )
}
