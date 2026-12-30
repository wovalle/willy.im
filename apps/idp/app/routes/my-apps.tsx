import { useState } from "react"
import { Link, redirect, useRevalidator } from "react-router"
import { Fingerprint, Loader2 } from "lucide-react"

import type { Route } from "./+types/my-apps"
import { authClient } from "~/lib/auth-client"
import { pageTitle } from "~/lib/brand"
import { langOf } from "~/lib/lang"
import { loginCopy, signInErrorText, type SignInError } from "~/lib/login-copy"
import { appsOf } from "~/lib/my-apps.server"
import { Doorway } from "~/components/doorway"
import { Door, Hallway } from "~/components/hallway"
import { LanguageSwitch } from "~/components/language-switch"
import { Button } from "~/components/ui/button"
import { appContext } from "~/context"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].appsTitle)
}

// Where someone ends up who signed in on the way to no app, and isn't an admin
// (console.server.ts): the doors that open for them.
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
    hasPasskey: passkeys.length > 0,
  }
}

const LINK = "text-muted-foreground h-11"

export default function MyApps({ loaderData }: Route.ComponentProps) {
  const { lang, apps, name, email, hasPasskey } = loaderData
  const t = loginCopy[lang]
  const revalidator = useRevalidator()
  const [pending, setPending] = useState<null | "passkey" | "signout">(null)
  const [added, setAdded] = useState(false)
  const [error, setError] = useState<SignInError | null>(null)
  const errorText = error && signInErrorText(t, null, error, t.passkeyFailed)

  async function addPasskey() {
    setError(null)
    setPending("passkey")
    const res = await authClient.passkey.addPasskey({ name: email })
    setPending(null)
    if (res?.error) return setError(res.error)
    setAdded(true)
    await revalidator.revalidate()
  }

  async function signOut() {
    setPending("signout")
    await authClient.signOut()
    window.location.assign("/login")
  }

  const more = (
    <div className="flex flex-col gap-4">
      {added ? (
        <p className="text-sm" role="status">
          {t.passkeyAdded}
        </p>
      ) : hasPasskey ? null : (
        <Button variant="outline" className="h-11 text-base" onClick={addPasskey} disabled={!!pending}>
          {pending === "passkey" ? <Loader2 className="size-4 animate-spin" /> : <Fingerprint className="size-4" />}
          {t.addPasskey}
        </Button>
      )}
      {errorText ? (
        <p className="text-destructive text-sm" role="alert">
          {errorText}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-center">
        <Button variant="link" className={LINK} nativeButton={false} render={<Link to="/name">{t.rename}</Link>} />
        <Button variant="link" className={LINK} nativeButton={false} render={<Link to="/account">{t.account}</Link>} />
        <Button variant="link" className={LINK} onClick={signOut} disabled={!!pending}>
          {t.signOut}
        </Button>
      </div>
    </div>
  )

  if (!apps.length)
    return (
      <Doorway lang={lang} app={null} pose="stop" says={t.appsNone(name)}>
        {more}
      </Doorway>
    )

  return (
    <main id="main" lang={lang} className="mx-auto flex min-h-svh max-w-4xl flex-col items-center p-3 sm:justify-center sm:p-6">
      <Hallway says={t.appsHeading(name)} doors={apps.map((app) => <Door key={app.href} app={app} />)}>
        {more}
      </Hallway>
      <LanguageSwitch lang={lang} />
    </main>
  )
}
