import { Link, redirect } from "react-router"

import type { Route } from "./+types/invite.accept"
import { getApplicationByApp } from "~/lib/admin.server"
import { pageTitle } from "~/lib/brand"
import { consentClient } from "~/lib/consent.server"
import { langOf } from "~/lib/lang"
import { loginCopy } from "~/lib/login-copy"
import { claimInvitationsForUser, getInvitationByToken } from "~/lib/members.server"
import { trackServerEvent } from "~/lib/luchy.server"
import { wayBack } from "~/lib/way-back.server"
import { AppTiles } from "~/components/app-tiles"
import { LanguageSwitch } from "~/components/language-switch"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { appContext } from "~/context"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].inviteTitle)
}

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
          userAgent: request.headers.get("user-agent") ?? undefined,
          payload: { app: invite.applicationId },
        },
        { user: session.user.id, actor: session.session.impersonatedBy ?? undefined },
      ),
    )
    throw redirect(next)
  }

  const client = application ? await consentClient(context, application.clientId, null) : null
  return {
    lang,
    state: "ready" as const,
    app: client?.name ?? invite.applicationId,
    icon: client?.icon ?? null,
    email: invite.email,
    signedInAs: session?.user.email ?? null,
    // Signing in claims the invitation (auth.server.ts), so this page is done by then.
    login: `/login?${new URLSearchParams({ email: invite.email, next })}`,
  }
}

export default function InviteAccept({ loaderData }: Route.ComponentProps) {
  const { lang } = loaderData
  const t = loginCopy[lang]
  return (
    <main id="main" lang={lang} className="flex min-h-svh flex-col items-center justify-center gap-2 p-6">
      <Card className="w-full max-w-sm">
        {loaderData.state === "ready" ? (
          <>
            <CardHeader>
              <AppTiles app={{ name: loaderData.app, icon: loaderData.icon }} />
              <CardTitle render={<h1 />} className="text-xl">
                {t.inviteHeading(loaderData.app)}
              </CardTitle>
              <CardDescription>
                {loaderData.signedInAs ? `${t.inviteOther(loaderData.signedInAs)} ` : null}
                {t.inviteIntro(loaderData.email)}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                className="h-11 w-full text-base"
                nativeButton={false}
                render={<Link to={loaderData.login}>{t.inviteAccept}</Link>}
              />
            </CardContent>
          </>
        ) : (
          <>
            <CardHeader>
              <AppTiles app={null} />
              <CardTitle render={<h1 />} className="text-xl">
                {loaderData.state === "expired" ? t.inviteExpired : t.inviteInvalid}
              </CardTitle>
              <CardDescription>
                {loaderData.state === "expired" ? t.inviteExpiredText : t.inviteInvalidText}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                className="h-11 w-full text-base"
                nativeButton={false}
                render={<Link to="/login">{t.signIn}</Link>}
              />
            </CardContent>
          </>
        )}
      </Card>
      <LanguageSwitch lang={lang} />
    </main>
  )
}
