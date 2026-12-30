import { useEffect, useState } from "react"
import { data, useSearchParams } from "react-router"
import { Fingerprint, Loader2 } from "lucide-react"

import type { Route } from "./+types/login"
import { authClient } from "~/lib/auth-client"
import { pageTitle } from "~/lib/brand"
import { consentClient } from "~/lib/consent.server"
import { googleConfigured } from "~/lib/google.server"
import { helpHref } from "~/lib/help"
import { langCookie, langOf } from "~/lib/lang"
import { clientLog } from "~/lib/log"
import { loginCopy, REFUSED, signInErrorText, type SignInError } from "~/lib/login-copy"
import { getInvitationByToken } from "~/lib/members.server"
import { safeNext } from "~/lib/next-url"
import { destination, dropExpiredSignedQuery, LOGIN_QUERY_HEADER, withoutCallbackError } from "~/lib/oauth-query"
import { signupPolicy } from "~/lib/signup.server"
import { wayBack } from "~/lib/way-back.server"
import { appContext } from "~/context"
import { Doorway } from "~/components/doorway"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"

export function meta({ loaderData }: Route.MetaArgs) {
  const t = loginCopy[loaderData?.lang ?? "en"]
  if (loaderData?.app && loaderData.invitation) return pageTitle(t.inviteTitle, loaderData.app.name)
  return pageTitle(t.title)
}

// Mid-OIDC, the plugin sends the user here with the authorize request on the
// query. An invitation, or a request that expired (see oauth-query.ts), has the
// app's address in `next` instead. Either way, the page is that app's door.
export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const params = new URL(request.url).searchParams
  const { clientId, redirectUri } = destination(params)
  const asking = params.has("sig")
  const token = params.get("invite")
  const [client, policy, back, invitation] = await Promise.all([
    consentClient(context, clientId, redirectUri),
    signupPolicy(context, clientId),
    wayBack(context, clientId, redirectUri),
    token ? getInvitationByToken(context, token) : null,
  ])
  // Without a request, only an app of ours: `next` goes nowhere else.
  const app = client.own || (asking && client.known) ? client : null
  return {
    lang: langOf(request),
    google: googleConfigured(context.getAppEnv()),
    // Why Google sent them back (Better Auth's callback adds it to this URL).
    error: /^\w{1,60}$/.exec(params.get("error") ?? "")?.[0] ?? null,
    wayBack: asking ? back : null,
    app: app && { name: app.name, logo: app.logo, color: app.color, help: app.help, listed: policy?.open === false },
    invitation:
      invitation && invitation.applicationId === policy?.app && invitation.expiresAt.getTime() > Date.now()
        ? { by: invitation.invitedBy }
        : null,
  }
}

/** The language switch, of every sign-in page (components/language-switch.tsx). */
export async function action({ request }: Route.ActionArgs) {
  const cookie = langCookie((await request.formData()).get("lang"))
  if (!cookie) throw new Response("Unknown language", { status: 400 })
  return data(null, { headers: { "set-cookie": cookie } })
}

const CODE_LENGTH = 6

const BIG = "h-11 text-base"
/** Another way, under the main one. */
const QUIET = `${BIG} underline decoration-foreground/30 underline-offset-4`

export default function Login({ loaderData }: Route.ComponentProps) {
  const { app, lang, google, invitation } = loaderData
  const appName = app?.name ?? null
  const t = loginCopy[lang]
  const [searchParams] = useSearchParams()
  const [step, setStep] = useState<"email" | "code">("email")
  const [email, setEmail] = useState(() => searchParams.get("email") ?? "")
  const [code, setCode] = useState("")
  const [resent, setResent] = useState(false)
  const [pending, setPending] = useState<null | "google" | "email" | "code" | "passkey">(null)
  const [error, setError] = useState<(SignInError & { sending?: boolean }) | null>(
    loaderData.error ? { code: loaderData.error } : null,
  )
  const [expired, setExpired] = useState(false)

  const busy = pending !== null
  const refused = error?.code === REFUSED
  const errorText = error && !refused && signInErrorText(t, appName, error, error.sending ? t.sendFailed : t.failed)

  function says() {
    if (refused) return t.notFoundUser(appName)
    if (step === "code") return t.codeSent(email)
    if (app && invitation) return t.holdInvited(app.name, invitation.by)
    if (app?.listed) return t.holdListed(app.name)
    return t.hold(appName)
  }

  // An authorize request expires ten minutes after the redirect here, and every
  // auth call carrying it fails from then on. Drop it as soon as it does —
  // on load, when the tab comes back, and right before each call — so the page
  // keeps working as a plain sign-in. One that still ends at the app when the
  // app has a login of its own to go to; otherwise they're told to start over.
  function dropExpired() {
    if (dropExpiredSignedQuery(loaderData.wayBack)) setExpired(!loaderData.wayBack)
  }

  useEffect(() => {
    // Shown once: a reload, or the next trip to Google, starts clean.
    window.history.replaceState(window.history.state, "", withoutCallbackError(window.location.href))
    dropExpired()
    // Back from Google with the browser's Back button: the page is restored as
    // it was left, waiting.
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) setPending(null)
    }
    document.addEventListener("visibilitychange", dropExpired)
    window.addEventListener("pageshow", restored)
    return () => {
      document.removeEventListener("visibilitychange", dropExpired)
      window.removeEventListener("pageshow", restored)
    }
  }, [])

  function start(what: NonNullable<typeof pending>) {
    setError(null)
    setResent(false)
    setPending(what)
    dropExpired()
  }

  // The client plugin sends the app's authorize request along, and the server
  // keeps it while the person is at Google: the callback resumes it and goes to
  // the app, not to `callbackURL`. A failure comes back to this same URL, so
  // another way in still ends at the app.
  async function continueWithGoogle() {
    start("google")
    const { data, error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: safeNext(window.location.search) ?? "/",
      errorCallbackURL: window.location.href,
    })
    if (data?.url) return window.location.assign(data.url)
    setPending(null)
    setError(error ?? {})
  }

  async function sendCode() {
    start("email")
    const { error } = await authClient.emailOtp.sendVerificationOtp(
      { email, type: "sign-in" },
      // The email's link has to end at the same place as the code.
      { headers: { [LOGIN_QUERY_HEADER]: window.location.search } },
    )
    setPending(null)
    if (error) return setError({ ...error, sending: true })
    setResent(step === "code")
    setCode("")
    setStep("code")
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

  async function verifyCode(otp: string) {
    start("code")
    const { data, error } = await authClient.signIn.emailOtp({ email, otp })
    setPending(null)
    // The code was right, but not for this app: another email may be.
    if (error?.code === REFUSED) setStep("email")
    if (error) return setError(error)
    continueAfterSignIn(data)
  }

  async function signInWithPasskey() {
    start("passkey")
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
        setError(res.error)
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
      setError({ code: err instanceof Error ? err.name : undefined })
    } finally {
      setPending(null)
    }
  }

  return (
    <Doorway
      lang={lang}
      app={app}
      own={!!invitation}
      pose={step === "code" ? "list" : "stop"}
      says={says()}
      bold={step === "code" ? email : appName}
      refuses={refused}
    >
      {expired ? (
        <p className="text-muted-foreground text-sm" role="status">
          {t.expired(appName)}
        </p>
      ) : null}
      {errorText ? (
        <p className="text-destructive text-sm" role="alert">
          {errorText}
        </p>
      ) : null}

      {refused ? <p className="text-muted-foreground text-sm">{t.notFoundUserHint}</p> : null}

      {step === "email" ? (
        <>
          {google ? (
            <>
              <Button
                onClick={continueWithGoogle}
                disabled={busy}
                className={`${BIG} gap-2.5 bg-white text-neutral-900 hover:bg-neutral-200`}
              >
                {pending === "google" ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <img src="/google.svg" alt="" className="size-5" />
                )}
                {t.google}
              </Button>
              <div aria-hidden="true" className="flex items-center gap-3">
                <div className="bg-border h-px flex-1" />
                <span className="text-muted-foreground text-xs">{t.or}</span>
                <div className="bg-border h-px flex-1" />
              </div>
            </>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void sendCode()
            }}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">{t.email}</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email webauthn"
                placeholder={t.emailPlaceholder}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={busy}
                className="h-11"
              />
            </div>
            <Button type="submit" variant={google && !email ? "outline" : "default"} disabled={busy || !email} className={BIG}>
              {pending === "email" ? <Loader2 className="size-4 animate-spin" /> : null}
              {t.sendCode}
            </Button>
          </form>

          <Button variant="outline" onClick={signInWithPasskey} disabled={busy} className={BIG}>
            {pending === "passkey" ? <Loader2 className="size-4 animate-spin" /> : <Fingerprint className="size-4" />}
            {t.passkey}
          </Button>
          {!refused ? (
            <p className="text-muted-foreground text-center text-sm">{t.firstTime(google)}</p>
          ) : app?.help ? (
            <Button
              variant="ghost"
              className={QUIET}
              nativeButton={false}
              render={<a href={helpHref(app.help)}>{t.help(app.name)}</a>}
            />
          ) : (
            <p className="text-muted-foreground text-center text-sm">{t.helpAsk(appName)}</p>
          )}
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void verifyCode(code)
          }}
          className="flex flex-col gap-3"
        >
          <Label htmlFor="code">{t.code}</Label>
          <Input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH)
              setCode(digits)
              if (digits.length === CODE_LENGTH && digits !== code) void verifyCode(digits)
            }}
            required
            disabled={busy}
            autoFocus
            aria-describedby="code-hint"
            className="h-14 text-center font-mono text-2xl indent-[0.4em] tracking-[0.4em] md:text-2xl"
          />
          <p id="code-hint" className="text-muted-foreground text-sm">
            {t.codeHint}
          </p>
          <Button type="submit" disabled={busy || code.length < CODE_LENGTH} className={BIG}>
            {pending === "code" ? <Loader2 className="size-4 animate-spin" /> : null}
            {t.confirmCode}
          </Button>
          <p className="text-muted-foreground text-center text-sm" role="status">
            {resent ? t.resent : t.spam}
          </p>
          <Button type="button" variant="ghost" disabled={busy} onClick={sendCode} className={QUIET}>
            {pending === "email" ? <Loader2 className="size-4 animate-spin" /> : null}
            {t.resend}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setStep("email")
              setCode("")
              setResent(false)
              setError(null)
            }}
            className={QUIET}
          >
            {t.otherEmail}
          </Button>
        </form>
      )}
    </Doorway>
  )
}
