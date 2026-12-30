import { useState } from "react"
import { Form, redirect, useNavigate, useNavigation, useRevalidator } from "react-router"
import { Check, Fingerprint, Loader2, Trash2 } from "lucide-react"

import type { Route } from "./+types/account"
import { consoleContext, consoleLang } from "~/lib/console.server"
import { authClient } from "~/lib/auth-client"
import { pageTitle } from "~/lib/brand"
import { googleConfigured } from "~/lib/google.server"
import { loginCopy, signInErrorText, type LoginCopy } from "~/lib/login-copy"
import { NAME_MAX_LENGTH } from "~/lib/name-step"
import { Avatar } from "~/components/avatar"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"
import { appContext } from "~/context"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].accountTitle)
}

/** Tall enough for a thumb. */
const FIELD = "h-11 sm:h-9"

type Passkey = { id: string; name?: string | null }

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const { caller } = await consoleContext(context, request, null)
  // Server-rendered: passkeys come from the loader (session-authenticated), not a
  // client fetch. Add/delete still run client-side (WebAuthn), then revalidate.
  const passkeys = (await context.services.auth.api.listPasskeys({
    headers: request.headers,
  })) as Passkey[]
  // Who they are is the session's, not an authorization fact.
  const session = await context.services.auth.api.getSession({ headers: request.headers })
  // An admin acting as this person has no business connecting a Google account
  // to them: it would open theirs from then on.
  const google = googleConfigured(context.getAppEnv()) && !session?.session.impersonatedBy
  const accounts = google ? await context.services.auth.api.listUserAccounts({ headers: request.headers }) : []
  return {
    lang: consoleLang(caller, request),
    google: google
      ? {
          connected: accounts.some((account) => account.providerId === "google"),
          error: new URL(request.url).searchParams.get("error"),
        }
      : null,
    user: {
      id: session?.user.id ?? "",
      name: session?.user.name ?? null,
      image: session?.user.image ?? null,
      email: session?.user.email ?? "",
    },
    passkeys,
  }
}

/** Connect Google: off to Google and back here (link.discord.tsx does the same). */
export async function action({ request, context: router }: Route.ActionArgs) {
  const context = router.get(appContext)
  const session = await context.services.auth.api.getSession({ headers: request.headers })
  if (!session) throw redirect("/login")
  if (!googleConfigured(context.getAppEnv()) || session.session.impersonatedBy)
    throw new Response("Not available", { status: 403 })

  const { headers, response } = await context.services.auth.api.linkSocialAccount({
    body: { provider: "google", callbackURL: "/account", errorCallbackURL: "/account" },
    headers: request.headers,
    returnHeaders: true,
  })
  // The callback compares `state` with a cookie, so it has to reach the browser.
  const cookies = new Headers()
  for (const cookie of headers.getSetCookie()) cookies.append("set-cookie", cookie)
  throw redirect(response.url, { headers: cookies })
}

/** A callback's `?error=`, in words the person can act on; null when they backed out. */
function googleErrorText(t: LoginCopy, code: string): string | null {
  switch (code) {
    case "access_denied":
      return null
    case "account_already_linked_to_different_user":
      return t.googleTaken
    case "unable_to_link_account":
      return t.googleUnverified
    default:
      return t.googleFailed
  }
}

export default function Account({ loaderData }: Route.ComponentProps) {
  const { lang, user, passkeys, google } = loaderData
  const t = loginCopy[lang]
  const navigate = useNavigate()
  const revalidator = useRevalidator()
  const [pending, setPending] = useState<null | "signout" | "add" | string>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState("")

  async function signOut() {
    setPending("signout")
    await authClient.signOut()
    navigate("/login")
  }

  async function addPasskey(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    setError(null)
    setPending("add")
    try {
      const res = await authClient.passkey.addPasskey({ name: trimmed })
      if (res?.error) {
        setError(signInErrorText(t, null, res.error, t.passkeyFailed))
        return
      }
      setName("")
      await revalidator.revalidate()
    } catch {
      // User dismissed the system prompt — nothing to report.
    } finally {
      setPending(null)
    }
  }

  async function removePasskey(id: string) {
    setError(null)
    setPending(id)
    try {
      await authClient.passkey.deletePasskey({ id })
      await revalidator.revalidate()
    } finally {
      setPending(null)
    }
  }

  return (
    <div lang={lang} className="flex flex-col gap-6">
      <header className="flex items-center gap-3">
        {user.id ? <Avatar userId={user.id} src={user.image} size={48} /> : null}
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{t.accountTitle}</h1>
          <p className="text-muted-foreground truncate text-sm">{user.email}</p>
        </div>
      </header>

      <NameCard t={t} name={user.name ?? ""} />

      <Card>
        <CardHeader>
          <CardTitle>{t.passkeysTitle}</CardTitle>
          <CardDescription>{t.passkeysHint}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {passkeys.length === 0 ? null : (
            <ul className="flex flex-col gap-1">
              {passkeys.map((pk) => (
                <li
                  key={pk.id}
                  className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
                >
                  <span className="flex items-center gap-2 text-sm">
                    <Fingerprint className="text-muted-foreground size-4" />
                    {pk.name || t.passkeyUnnamed}
                  </span>
                  <button
                    type="button"
                    aria-label={t.passkeyRemove(pk.name || t.passkeyUnnamed)}
                    onClick={() => removePasskey(pk.id)}
                    disabled={!!pending}
                    className="text-muted-foreground hover:text-destructive -m-2 rounded-md p-2 disabled:opacity-50"
                  >
                    {pending === pk.id ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Trash2 className="size-4" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={addPasskey} className="flex flex-col gap-2">
            <Label htmlFor="passkey-name">{t.passkeyName}</Label>
            <div className="flex gap-2">
              <Input
                id="passkey-name"
                placeholder={t.passkeyNamePlaceholder}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!!pending}
                className={FIELD}
              />
              <Button type="submit" variant="outline" disabled={!!pending || !name.trim()} className={FIELD}>
                {pending === "add" ? <Loader2 className="size-4 animate-spin" /> : <Fingerprint className="size-4" />}
                {t.passkeyNew}
              </Button>
            </div>
          </form>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {google ? <GoogleCard t={t} {...google} /> : null}

      <Button variant="outline" onClick={signOut} disabled={!!pending} className={`${FIELD} self-start`}>
        {pending === "signout" ? <Loader2 className="size-4 animate-spin" /> : null}
        {t.signOut}
      </Button>
    </div>
  )
}

function GoogleCard({ t, connected, error }: { t: LoginCopy; connected: boolean; error: string | null }) {
  const leaving = useNavigation().formMethod === "POST"
  const errorText = error && googleErrorText(t, error)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Google</CardTitle>
        <CardDescription>{t.googleHint}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        {connected ? (
          <p className="flex items-center gap-2 text-sm">
            <Check className="text-primary size-4" />
            {t.googleConnected}
          </p>
        ) : (
          <Form method="post">
            <Button type="submit" variant="outline" disabled={leaving} className={FIELD}>
              {leaving ? <Loader2 className="size-4 animate-spin" /> : <img src="/google.svg" alt="" className="size-4" />}
              {t.googleConnect}
            </Button>
          </Form>
        )}
        {errorText ? (
          <p role="alert" className="text-destructive text-sm">
            {errorText}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

function NameCard({ t, name: current }: { t: LoginCopy; name: string }) {
  const revalidator = useRevalidator()
  const [name, setName] = useState(current)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = name.trim()

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPending(true)
    const { error } = await authClient.updateUser({ name: trimmed })
    if (error) setError(signInErrorText(t, null, error, t.nameFailed))
    // The header shows it too, so the layout has to read it again.
    else await revalidator.revalidate()
    setPending(false)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.accountName}</CardTitle>
        <CardDescription>{t.accountNameHint}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form onSubmit={save} className="flex gap-2">
          <Input
            aria-label={t.accountName}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={NAME_MAX_LENGTH}
            disabled={pending}
            className={FIELD}
          />
          <Button type="submit" variant="outline" disabled={pending || !trimmed || trimmed === current} className={FIELD}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t.save}
          </Button>
        </form>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
