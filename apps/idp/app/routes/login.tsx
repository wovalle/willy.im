import { useEffect, useState } from "react"
import { useSearchParams } from "react-router"
import { Fingerprint, Loader2, Mail } from "lucide-react"

import type { Route } from "./+types/login"
import { authClient, authErrorText } from "~/lib/auth-client"
import { BRAND, pageTitle } from "~/lib/brand"
import { consentClient } from "~/lib/consent.server"
import { UNNAMED_CLIENT } from "~/lib/client-display"
import { clientLog } from "~/lib/log"
import { safeNext } from "~/lib/next-url"
import { dropExpiredSignedQuery } from "~/lib/oauth-query"
import { appContext } from "~/context"
import { GuachiMark } from "~/components/guachi-mark"
import { Button } from "~/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"

export function meta() {
  return pageTitle("Sign in")
}

// Mid-OIDC, the plugin sends the user here with the authorize request on the
// query; name the app, for when that request expires (see oauth-query.ts).
export async function loader({ request, context: router }: Route.LoaderArgs) {
  const params = new URL(request.url).searchParams
  if (!params.has("sig")) return { appName: null }
  const client = await consentClient(router.get(appContext), params.get("client_id"), params.get("redirect_uri"))
  return { appName: client.name === UNNAMED_CLIENT ? null : client.name }
}

type Step = "email" | "otp"

export default function Login({ loaderData }: Route.ComponentProps) {
  const { appName } = loaderData
  const [searchParams] = useSearchParams()
  const [step, setStep] = useState<Step>("email")
  const [email, setEmail] = useState(() => searchParams.get("email") ?? "")
  const [code, setCode] = useState("")
  const [pending, setPending] = useState<null | "email" | "otp" | "passkey">(null)
  const [error, setError] = useState<string | null>(null)

  const [expired, setExpired] = useState(false)

  const busy = pending !== null

  // An authorize request expires ten minutes after the redirect here, and every
  // auth call carrying it fails from then on. Drop it as soon as it does —
  // on load, when the tab comes back, and right before each call — so the page
  // keeps working as a plain sign-in.
  function dropExpired() {
    if (dropExpiredSignedQuery()) setExpired(true)
  }

  useEffect(() => {
    dropExpired()
    document.addEventListener("visibilitychange", dropExpired)
    return () => document.removeEventListener("visibilitychange", dropExpired)
  }, [])

  async function sendCode(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPending("email")
    dropExpired()
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" })
    setPending(null)
    if (error) return setError(authErrorText(error, "Couldn't send the code."))
    setStep("otp")
  }

  // When an OIDC authorization is pending, the oauth-provider client attaches the
  // signed query to the sign-in request and the server returns a URL to resume the
  // flow (→ consent or back to the client). Honor it instead of going home.
  // Full-document navigation (not RR navigate) so the just-set session cookie is
  // sent on the destination request — a client transition races the cookie and
  // bounces back to /login.
  function continueAfterSignIn(data: unknown) {
    const url = (data as { url?: string } | null)?.url
    // An OIDC resume URL outranks `next`: that flow is mid-handshake and has a
    // signed query to hand back, while `next` is only ever a convenience.
    const next = safeNext(window.location.search)
    clientLog.info("signin.continue", { hasUrl: !!url, url, next, search: window.location.search || undefined })
    window.location.assign(url ?? next ?? "/")
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setPending("otp")
    dropExpired()
    const { data, error } = await authClient.signIn.emailOtp({ email, otp: code })
    setPending(null)
    if (error) return setError(authErrorText(error, "Invalid or expired code."))
    continueAfterSignIn(data)
  }

  async function signInWithPasskey() {
    setError(null)
    setPending("passkey")
    dropExpired()
    clientLog.info("passkey.signin.start", {
      origin: window.location.origin,
      webauthnAvailable: typeof window.PublicKeyCredential !== "undefined",
    })
    try {
      const res = await authClient.signIn.passkey()
      clientLog.info("passkey.signin.result", {
        hasData: !!res?.data,
        data: res?.data,
        error: res?.error ? { status: res.error.status, message: res.error.message } : null,
      })
      if (res?.error) {
        setError(authErrorText(res.error, "Passkey sign-in failed."))
        return
      }
      // Confirm a session actually exists before navigating (the real bug suspect).
      const session = await authClient.getSession()
      clientLog.info("passkey.signin.session", { hasSession: !!session?.data })
      continueAfterSignIn(res?.data)
    } catch (err) {
      clientLog.error("passkey.signin.threw", {
        name: err instanceof Error ? err.name : typeof err,
        message: err instanceof Error ? err.message : String(err),
      })
      setError(err instanceof Error ? `Passkey sign-in failed: ${err.message}` : "Passkey sign-in failed.")
    } finally {
      setPending(null)
    }
  }

  return (
    <main id="main" className="flex min-h-screen flex-col items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="bg-primary/10 text-primary mb-2 flex size-10 items-center justify-center rounded-lg">
            <GuachiMark className="size-7" />
          </div>
          <CardTitle>Sign in with {BRAND}</CardTitle>
          <CardDescription>
            {step === "otp"
              ? `El ${BRAND} sent a code to ${email}.`
              : appName
                ? `Use your ${BRAND} account to get into ${appName}.`
                : "One account for all your apps."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {expired ? (
            <p className="text-muted-foreground text-sm" role="status">
              Your sign-in request from {appName ?? "the app"} expired. Sign in here, then start again
              from {appName ?? "the app"}.
            </p>
          ) : null}
          {step === "email" ? (
            <>
              <form onSubmit={sendCode} className="flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email webauthn"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    disabled={busy}
                  />
                </div>
                <Button type="submit" disabled={busy || !email}>
                  {pending === "email" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Mail className="size-4" />
                  )}
                  Continue with email
                </Button>
              </form>

              <div aria-hidden="true" className="flex items-center gap-3">
                <div className="bg-border h-px flex-1" />
                <span className="text-muted-foreground text-xs">or</span>
                <div className="bg-border h-px flex-1" />
              </div>

              <Button variant="outline" onClick={signInWithPasskey} disabled={busy}>
                {pending === "passkey" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Fingerprint className="size-4" />
                )}
                Sign in with a passkey
              </Button>
            </>
          ) : (
            <form onSubmit={verifyCode} className="flex flex-col gap-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="code">Verification code</Label>
                <Input
                  id="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  disabled={busy}
                  autoFocus
                />
              </div>
              <Button type="submit" disabled={busy || code.length < 6}>
                {pending === "otp" ? <Loader2 className="size-4 animate-spin" /> : null}
                Verify &amp; sign in
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setStep("email")
                  setCode("")
                  setError(null)
                }}
              >
                Use a different email
              </Button>
            </form>
          )}

          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </main>
  )
}
