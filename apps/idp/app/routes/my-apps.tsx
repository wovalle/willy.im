import { useState } from "react"
import { Link, redirect } from "react-router"

import type { Route } from "./+types/my-apps"
import { authClient } from "~/lib/auth-client"
import { pageTitle } from "~/lib/brand"
import { langOf } from "~/lib/lang"
import { loginCopy } from "~/lib/login-copy"
import { appsOf } from "~/lib/my-apps.server"
import { LanguageSwitch } from "~/components/language-switch"
import { Greeting } from "~/components/doorway"
import { Mosaic, MosaicApp } from "~/components/mosaic"
import { PasskeyTip, tipDismissed } from "~/components/passkey-tip"
import { Button } from "~/components/ui/button"
import { appContext } from "~/context"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].appsTitle)
}

// Where someone ends up who signed in on the way to no app, and isn't an admin
// (console.server.ts): the apps they can enter.
export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const { api } = context.services.auth
  const session = await api.getSession({ headers: request.headers })
  if (!session) throw redirect("/login?next=/apps")
  const [apps, passkeys] = await Promise.all([
    appsOf(context, session.user.id),
    api.listPasskeys({ headers: request.headers }),
  ])
  return {
    lang: langOf(request),
    apps,
    name: session.user.name || null,
    email: session.user.email,
    suggestPasskey: apps.length > 0 && passkeys.length === 0 && !tipDismissed(request),
  }
}

const LINK = "text-muted-foreground h-11 underline decoration-foreground/30"

export default function MyApps({ loaderData }: Route.ComponentProps) {
  const { lang, apps, name, email, suggestPasskey } = loaderData
  const t = loginCopy[lang]
  const [leaving, setLeaving] = useState(false)

  async function signOut() {
    setLeaving(true)
    await authClient.signOut()
    window.location.assign("/login")
  }

  return (
    <main id="main" lang={lang} className="mx-auto flex min-h-svh max-w-2xl flex-col gap-8 p-4 pt-6 sm:p-8">
      <Greeting>{apps.length ? t.appsHeading(name) : t.appsNone(name)}</Greeting>

      {apps.length ? (
        <Mosaic>
          {apps.map((app) => (
            <MosaicApp key={app.href} app={app} />
          ))}
        </Mosaic>
      ) : (
        <div className="bg-card flex flex-col gap-2 rounded-xl p-4 ring-1 ring-foreground/10">
          <p>{t.appsNoneHint}</p>
          <p className="font-medium break-words">{email}</p>
        </div>
      )}

      <PasskeyTip t={t} suggest={suggestPasskey} />

      <footer className="mt-auto flex flex-wrap items-center justify-center">
        <Button variant="link" className={LINK} nativeButton={false} render={<Link to="/account">{t.account}</Link>} />
        <LanguageSwitch lang={lang} />
        <Button variant="link" className={LINK} onClick={signOut} disabled={leaving}>
          {t.signOut}
        </Button>
      </footer>
    </main>
  )
}
