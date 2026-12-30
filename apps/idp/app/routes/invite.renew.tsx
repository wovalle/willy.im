import { Form, Link, useNavigation } from "react-router"
import { Loader2 } from "lucide-react"

import type { Route } from "./+types/invite.renew"
import { getApplicationByApp } from "~/lib/admin.server"
import { pageTitle } from "~/lib/brand"
import { consentClient } from "~/lib/consent.server"
import { attempt, consoleContext, refused } from "~/lib/console.server"
import { langOf } from "~/lib/lang"
import { loginCopy } from "~/lib/login-copy"
import { getInvitation } from "~/lib/members.server"
import { Doorway } from "~/components/doorway"
import { Button } from "~/components/ui/button"
import { appContext, type AppContext } from "~/context"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].renewTitle, loaderData?.app?.name)
}

/** The invitation, for someone who may invite to its app; anyone else goes to sign in, or to their apps. */
async function open(context: AppContext, request: Request, id: string) {
  // Signed in first: whether an invitation exists is for the app's people to know.
  await consoleContext(context, request, null)
  const invitation = await getInvitation(context, id)
  if (!invitation) return null
  return { ...invitation, ctx: await consoleContext(context, request, invitation.app, "member:invite") }
}

/** Where the email to whoever invited someone leads, when that person asks for a new invitation. */
export async function loader({ request, context: router, params }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const lang = langOf(request)
  const invitation = await open(context, request, params.id)
  if (!invitation) return { lang, app: null, email: null }
  const application = await getApplicationByApp(context, invitation.app)
  const { name, logo, color } = await consentClient(context, application?.clientId ?? null, null)
  return { lang, app: { name, logo, color }, email: invitation.email }
}

export async function action({ request, context: router, params }: Route.ActionArgs) {
  const invitation = await open(router.get(appContext), request, params.id)
  if (!invitation) return { sent: false, error: null }
  const sent = await attempt(() => invitation.ctx.services.invitations.resend({ id: params.id }))
  return refused(sent) ? { sent: false, error: sent.error } : { sent: true, error: null }
}

const BIG = "h-11 w-full text-base"

export default function InviteRenew({ loaderData, actionData }: Route.ComponentProps) {
  const { lang, app, email } = loaderData
  const t = loginCopy[lang]
  const busy = useNavigation().state !== "idle"
  const home = <Button variant="outline" className={BIG} nativeButton={false} render={<Link to="/">{t.toApps}</Link>} />

  if (!app || !email)
    return (
      <Doorway lang={lang} app={null} pose="list" aside says={t.renewGone}>
        <p className="text-muted-foreground text-sm">{t.renewGoneHint}</p>
        {home}
      </Doorway>
    )
  if (actionData?.sent)
    return (
      <Doorway lang={lang} app={app} own pose="open" aside says={t.renewDone(email)} bold={email}>
        {home}
      </Doorway>
    )
  return (
    <Doorway lang={lang} app={app} own pose="list" aside says={t.renewHeading(email, app.name)} bold={email}>
      <p className="text-muted-foreground text-sm">{t.renewHint}</p>
      {actionData?.error ? (
        <p className="text-destructive text-sm" role="alert">
          {actionData.error}
        </p>
      ) : null}
      <Form method="post">
        <Button type="submit" className={BIG} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {t.renewButton}
        </Button>
      </Form>
      <Button
        variant="ghost"
        className={`${BIG} underline decoration-foreground/30 underline-offset-4`}
        nativeButton={false}
        render={<Link to="/">{t.notNow}</Link>}
      />
    </Doorway>
  )
}
