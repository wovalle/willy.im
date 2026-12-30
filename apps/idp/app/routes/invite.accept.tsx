import { Form, Link, redirect, useNavigation } from "react-router"
import { Loader2 } from "lucide-react"

import type { Route } from "./+types/invite.accept"
import { getApplicationByApp } from "~/lib/admin.server"
import { pageTitle } from "~/lib/brand"
import { consentClient } from "~/lib/consent.server"
import { langOf } from "~/lib/lang"
import { loginCopy } from "~/lib/login-copy"
import { askForRenewal, claimInvitationsForUser, getInvitationByToken, whoRenews } from "~/lib/members.server"
import { trackServerEvent } from "~/lib/luchy.server"
import { wayBack } from "~/lib/way-back.server"
import { Doorway } from "~/components/doorway"
import { Button } from "~/components/ui/button"
import { appContext } from "~/context"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].inviteTitle, loaderData?.app?.name)
}

/** Where an invitation's link lands: in the app, or at its door with their email filled in. */
export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const token = new URL(request.url).searchParams.get("token") ?? ""
  const invite = token ? await getInvitationByToken(context, token) : null

  const lang = langOf(request)
  if (!invite) return { lang, app: null, expired: null }
  const application = await getApplicationByApp(context, invite.applicationId)
  if (invite.expiresAt.getTime() < Date.now()) {
    const { name, logo, color } = await consentClient(context, application?.clientId ?? null, null)
    return {
      lang,
      app: application && { name, logo, color },
      expired: {
        by: invite.invitedBy,
        asked: !!invite.renewalRequestedAt,
        canAsk: (await whoRenews(context, invite)).length > 0,
      },
    }
  }

  const session = await context.services.auth.api.getSession({ headers: request.headers })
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

/** "Ask for a new one", on an invitation that expired. */
export async function action({ request, context: router }: Route.ActionArgs) {
  const context = router.get(appContext)
  const url = new URL(request.url)
  const token = url.searchParams.get("token") ?? ""
  try {
    return { failed: !(await askForRenewal(context, { origin: url.origin, token })) }
  } catch (error) {
    context.logger.error("invite.renewal_not_sent", { error: error instanceof Error ? error.message : String(error) })
    return { failed: true }
  }
}

const BIG = "h-11 w-full text-base"

export default function InviteAccept({ loaderData, actionData }: Route.ComponentProps) {
  const { lang, app, expired } = loaderData
  const t = loginCopy[lang]
  const busy = useNavigation().state !== "idle"
  const signIn = (
    <Button className={BIG} nativeButton={false} render={<Link to="/login">{t.inviteEnter}</Link>} />
  )

  if (expired?.asked)
    return (
      <Doorway lang={lang} app={app} own pose="list" says={t.inviteAsked(expired.by)}>
        <p className="text-muted-foreground text-sm">{t.inviteAskedHint}</p>
      </Doorway>
    )

  return (
    <Doorway lang={lang} app={app} own pose="stop" says={t.inviteInvalid} refuses>
      <p className="text-muted-foreground text-sm">{expired?.canAsk ? t.inviteAsk(expired.by) : t.inviteUsed}</p>
      {actionData?.failed ? (
        <p className="text-destructive text-sm" role="alert">
          {t.inviteAskFailed}
        </p>
      ) : null}
      {expired?.canAsk ? (
        <Form method="post">
          <Button type="submit" className={BIG} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {t.inviteAskButton}
          </Button>
        </Form>
      ) : (
        signIn
      )}
    </Doorway>
  )
}
