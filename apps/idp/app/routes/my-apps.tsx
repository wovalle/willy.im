import { useState } from "react"
import { Link, redirect, useRevalidator } from "react-router"
import { Loader2 } from "lucide-react"

import type { Route } from "./+types/my-apps"
import { authClient } from "~/lib/auth-client"
import { pageTitle } from "~/lib/brand"
import { langOf } from "~/lib/lang"
import { loginCopy, signInErrorText, type SignInError } from "~/lib/login-copy"
import { appsOf } from "~/lib/my-apps.server"
import { Doorway } from "~/components/doorway"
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

  return (
    <Doorway
      lang={lang}
      app={null}
      pose={apps.length ? "open" : "stop"}
      says={apps.length ? t.appsHeading(name) : t.appsNone(name)}
    >
      {apps.length ? (
        <ul className="grid grid-cols-3 gap-x-2 gap-y-4">
          {apps.map((app) => (
            <li key={app.href}>
              <a href={app.href} className="flex flex-col items-center gap-2 rounded-lg py-1 text-sm font-medium">
                {app.icon ? (
                  <img src={app.icon} alt="" referrerPolicy="no-referrer" className="size-16 rounded-2xl object-cover" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="bg-secondary flex size-16 items-center justify-center rounded-2xl text-2xl font-semibold text-white"
                    style={{ backgroundColor: app.color ?? undefined }}
                  >
                    {app.name[0].toUpperCase()}
                  </span>
                )}
                <span className="max-w-full truncate">{app.name}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      {added ? (
        <p className="text-sm" role="status">
          {t.passkeyAdded}
        </p>
      ) : hasPasskey ? null : (
        <Button variant="outline" className="h-11 text-base" onClick={addPasskey} disabled={!!pending}>
          {pending === "passkey" ? <Loader2 className="size-4 animate-spin" /> : null}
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
    </Doorway>
  )
}
