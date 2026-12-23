import { Link, redirect } from "react-router"

import type { Route } from "./+types/invite.accept"
import { getApplicationByApp } from "~/lib/admin.server"
import { BRAND, pageTitle } from "~/lib/brand"
import { clientDisplayName } from "~/lib/client-display"
import { claimInvitationsForUser, getInvitationByToken } from "~/lib/members.server"
import { trackServerEvent } from "~/lib/luchy.server"
import { wayBack } from "~/lib/way-back.server"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { appContext } from "~/context"

export function meta() {
  return pageTitle("Accept invitation")
}

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const token = new URL(request.url).searchParams.get("token") ?? ""
  const invite = token ? await getInvitationByToken(context, token) : null

  if (!invite) return { state: "invalid" as const }
  if (invite.expiresAt.getTime() < Date.now()) return { state: "expired" as const }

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

  return {
    state: "ready" as const,
    app: application ? clientDisplayName(application) : invite.applicationId,
    role: invite.role,
    email: invite.email,
    signedInAs: session?.user.email ?? null,
    // Signing in claims the invitation (auth.server.ts), so this page is done by then.
    login: `/login?${new URLSearchParams({ email: invite.email, next })}`,
  }
}

export default function InviteAccept({ loaderData }: Route.ComponentProps) {
  return (
    <main id="main" className="mx-auto flex min-h-svh max-w-md items-center justify-center p-6">
      <Card className="w-full">
        {loaderData.state === "ready" ? (
          <>
            <CardHeader>
              <CardTitle>You've been invited to {loaderData.app}</CardTitle>
              <CardDescription>
                Join <strong>{loaderData.app}</strong> as <strong>{loaderData.role}</strong> with your {BRAND}{" "}
                account, {loaderData.email}.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {loaderData.signedInAs ? (
                <p className="text-muted-foreground text-sm">
                  You're signed in as {loaderData.signedInAs}. Sign in as {loaderData.email} to
                  accept this invitation.
                </p>
              ) : null}
              <Button
                render={
                  <Link to={loaderData.login}>
                    Accept &amp; sign in
                  </Link>
                }
              />
            </CardContent>
          </>
        ) : (
          <>
            <CardHeader>
              <CardTitle>
                {loaderData.state === "expired" ? "Invitation expired" : "Invalid invitation"}
              </CardTitle>
              <CardDescription>
                {loaderData.state === "expired"
                  ? "This invitation has expired. Ask an admin to send a new one."
                  : "This invitation link is invalid or has already been used."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="outline" render={<Link to="/login">Go to sign in</Link>} />
            </CardContent>
          </>
        )}
      </Card>
    </main>
  )
}
