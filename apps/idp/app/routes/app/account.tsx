import { useState } from "react"
import { Form, redirect, useNavigate, useNavigation, useRevalidator } from "react-router"
import { Check, Fingerprint, Loader2, Plus, Trash2 } from "lucide-react"

import type { Route } from "./+types/account"
import { consoleContext } from "~/lib/console.server"
import { authClient, authErrorText } from "~/lib/auth-client"
import { BRAND, pageTitle } from "~/lib/brand"
import { googleConfigured } from "~/lib/google.server"
import { NAME_MAX_LENGTH } from "~/lib/name-step"
import { Avatar } from "~/components/avatar"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { appContext } from "~/context"

export function meta() {
  return pageTitle("Account")
}

type Passkey = { id: string; name?: string | null }

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  await consoleContext(context, request, null)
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
function googleErrorText(code: string): string | null {
  switch (code) {
    case "access_denied":
      return null
    case "account_already_linked_to_different_user":
      return `That Google account already opens a different ${BRAND} account. Pick another one.`
    case "unable_to_link_account":
      return "Google hasn't verified the email on that account. Verify it with Google, then try again."
    default:
      return "Google didn't finish connecting. Try again."
  }
}

export default function Account({ loaderData }: Route.ComponentProps) {
  const { user, passkeys, google } = loaderData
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
    if (!trimmed) {
      setError("Give the passkey a name first.")
      return
    }
    setError(null)
    setPending("add")
    try {
      const res = await authClient.passkey.addPasskey({ name: trimmed })
      if (res?.error) {
        setError(res.error.message ?? "Couldn't add passkey.")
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
    <div className="flex flex-col gap-6">
      <header className="flex items-center gap-3">
        {user.id ? <Avatar userId={user.id} src={user.image} size={48} /> : null}
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{user.name || user.email}</h1>
          <p className="text-muted-foreground text-sm">{user.email}</p>
        </div>
      </header>

      <NameCard name={user.name ?? ""} />

      <Card>
        <CardHeader>
          <CardTitle>Passkeys</CardTitle>
          <CardDescription>Sign in without a code, using your device or password manager.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {passkeys.length === 0 ? (
            <p className="text-muted-foreground text-sm">No passkeys yet. Add one below.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {passkeys.map((pk) => (
                <li
                  key={pk.id}
                  className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
                >
                  <span className="flex items-center gap-2 text-sm">
                    <Fingerprint className="text-muted-foreground size-4" />
                    {pk.name || "Unnamed passkey"}
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete passkey ${pk.name ?? ""}`}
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

          <form onSubmit={addPasskey} className="flex gap-2">
            <Input
              aria-label="Passkey name"
              placeholder="Name (e.g. 1Password, MacBook)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!!pending}
            />
            <Button type="submit" variant="outline" disabled={!!pending || !name.trim()}>
              {pending === "add" ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Add passkey
            </Button>
          </form>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {google ? <GoogleCard {...google} /> : null}

      <section aria-label="Session">
        <Button variant="outline" onClick={signOut} disabled={!!pending}>
          {pending === "signout" ? <Loader2 className="size-4 animate-spin" /> : null}
          Sign out
        </Button>
      </section>
    </div>
  )
}

function GoogleCard({ connected, error }: { connected: boolean; error: string | null }) {
  const leaving = useNavigation().formMethod === "POST"
  const errorText = error && googleErrorText(error)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Google</CardTitle>
        <CardDescription>
          {connected ? "You can sign in with your Google account." : "Sign in with your Google account, without a code."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        {connected ? (
          <p className="flex items-center gap-2 text-sm">
            <Check className="text-primary size-4" />
            Connected
          </p>
        ) : (
          <Form method="post">
            <Button type="submit" variant="outline" disabled={leaving}>
              {leaving ? <Loader2 className="size-4 animate-spin" /> : <img src="/google.svg" alt="" className="size-4" />}
              Connect Google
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

function NameCard({ name: current }: { name: string }) {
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
    if (error) setError(authErrorText(error, "Couldn't save your name."))
    // The header shows it too, so the layout has to read it again.
    else await revalidator.revalidate()
    setPending(false)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Name</CardTitle>
        <CardDescription>Shown in every app where you use your {BRAND} account.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form onSubmit={save} className="flex gap-2">
          <Input
            aria-label="Name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={NAME_MAX_LENGTH}
            disabled={pending}
          />
          <Button type="submit" variant="outline" disabled={pending || !trimmed || trimmed === current}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            Save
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
