import { useState } from "react"
import { redirect } from "react-router"
import { Loader2 } from "lucide-react"

import type { Route } from "./+types/name"
import { authClient } from "~/lib/auth-client"
import { pageTitle } from "~/lib/brand"
import { UNNAMED_CLIENT } from "~/lib/client-display"
import { consentClient } from "~/lib/consent.server"
import { langOf } from "~/lib/lang"
import { loginCopy, signInErrorText, type SignInError } from "~/lib/login-copy"
import { NAME_MAX_LENGTH } from "~/lib/name-step"
import { dropExpiredSignedQuery } from "~/lib/oauth-query"
import { wayBack } from "~/lib/way-back.server"
import { appContext } from "~/context"
import { AppTiles } from "~/components/app-tiles"
import { LanguageSwitch } from "~/components/language-switch"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].nameTitle)
}

// Reached from an authorize request by someone with no name (see name-step.ts),
// with that request, signed, on the query.
export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const url = new URL(request.url)
  const session = await context.services.auth.api.getSession({ headers: request.headers })
  if (!session) throw redirect(`/login${url.search}`)

  const client = await consentClient(
    context,
    url.searchParams.get("client_id"),
    url.searchParams.get("redirect_uri"),
  )
  return {
    lang: langOf(request),
    app: client.name === UNNAMED_CLIENT ? null : { name: client.name, icon: client.icon },
    wayBack: await wayBack(context, url.searchParams.get("client_id"), url.searchParams.get("redirect_uri")),
  }
}

export default function Name({ loaderData }: Route.ComponentProps) {
  const { app, lang } = loaderData
  const appName = app?.name ?? null
  const t = loginCopy[lang]
  const [name, setName] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<SignInError | null>(null)
  const [expired, setExpired] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPending(true)
    // Past its expiry the authorize request would take the name down with it
    // (see oauth-query.ts): save without it, and the app starts another one.
    const requestExpired = dropExpiredSignedQuery()
    const { data, error } = await authClient.updateUser({ name: name.trim() })
    if (error) {
      setPending(false)
      setError(error)
      return
    }
    if (requestExpired && !loaderData.wayBack) {
      setPending(false)
      setExpired(true)
      return
    }
    // The client plugin attached the authorize request, so the answer is where
    // it continues: consent, or back to the app.
    window.location.assign((data as { url?: string } | null)?.url ?? loaderData.wayBack ?? "/")
  }

  return (
    <main id="main" lang={lang} className="flex min-h-screen flex-col items-center justify-center gap-2 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <AppTiles app={app} />
          <CardTitle render={<h1 />} className="text-xl">
            {t.nameHeading}
          </CardTitle>
          <CardDescription>{t.nameIntro(appName)}</CardDescription>
        </CardHeader>
        <CardContent>
          {expired ? (
            <p className="text-sm" role="status">
              {t.nameSaved(appName)}
            </p>
          ) : (
            <form onSubmit={save} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="name">{t.nameTitle}</Label>
                <Input
                  id="name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={NAME_MAX_LENGTH}
                  required
                  disabled={pending}
                  autoFocus
                  className="h-11"
                />
              </div>
              <Button type="submit" disabled={pending || !name.trim()} className="h-11 text-base">
                {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                {t.allow}
              </Button>
              {error ? (
                <p className="text-destructive text-sm" role="alert">
                  {signInErrorText(t, appName, error, t.nameFailed)}
                </p>
              ) : null}
            </form>
          )}
        </CardContent>
      </Card>
      <LanguageSwitch lang={lang} />
    </main>
  )
}
