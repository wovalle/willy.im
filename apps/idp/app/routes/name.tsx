import { useState } from "react"
import { redirect } from "react-router"
import { Loader2, UserRound } from "lucide-react"

import type { Route } from "./+types/name"
import { authClient, authErrorText } from "~/lib/auth-client"
import { BRAND, pageTitle } from "~/lib/brand"
import { UNNAMED_CLIENT } from "~/lib/client-display"
import { consentClient } from "~/lib/consent.server"
import { NAME_MAX_LENGTH } from "~/lib/name-step"
import { dropExpiredSignedQuery } from "~/lib/oauth-query"
import { wayBack } from "~/lib/way-back.server"
import { appContext } from "~/context"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"

export function meta() {
  return pageTitle("Your name")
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
    appName: client.name === UNNAMED_CLIENT ? null : client.name,
    wayBack: await wayBack(context, url.searchParams.get("client_id"), url.searchParams.get("redirect_uri")),
  }
}

export default function Name({ loaderData }: Route.ComponentProps) {
  const { appName } = loaderData
  const [name, setName] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
      setError(authErrorText(error, "Couldn't save your name."))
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
    <main id="main" className="flex min-h-screen flex-col items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="bg-primary/10 text-primary mb-2 flex size-10 items-center justify-center rounded-lg">
            <UserRound aria-hidden="true" className="size-5" />
          </div>
          <CardTitle>What's your name?</CardTitle>
          <CardDescription>
            {appName ? `${appName} and the other apps` : "The apps"} where you use your {BRAND} account will show it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {expired ? (
            <p className="text-sm" role="status">
              Your name is saved, but your sign-in request expired. Go back to {appName ?? "the app"} and
              sign in again.
            </p>
          ) : (
            <form onSubmit={save} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="name">Name</Label>
                <Input
                  id="name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={NAME_MAX_LENGTH}
                  required
                  disabled={pending}
                  autoFocus
                />
              </div>
              <Button type="submit" disabled={pending || !name.trim()}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                Continue
              </Button>
              {error ? (
                <p className="text-destructive text-sm" role="alert">
                  {error}
                </p>
              ) : null}
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
