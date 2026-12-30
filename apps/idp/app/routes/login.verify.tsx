import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "react-router"
import { Loader2 } from "lucide-react"

import type { Route } from "./+types/login.verify"
import { authClient } from "~/lib/auth-client"
import { pageTitle } from "~/lib/brand"
import { destinationApp } from "~/lib/consent.server"
import { langOf } from "~/lib/lang"
import { loginCopy, signInErrorText, type SignInError } from "~/lib/login-copy"
import { safeNext } from "~/lib/next-url"
import { dropExpiredSignedQuery, withoutCode } from "~/lib/oauth-query"
import { wayBack } from "~/lib/way-back.server"
import { appContext } from "~/context"
import { Doorway } from "~/components/doorway"
import { Button } from "~/components/ui/button"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].title, loaderData?.invited ? loaderData.app?.name : null)
}

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const params = new URL(request.url).searchParams
  const [app, back] = await Promise.all([
    destinationApp(context, params),
    wayBack(context, params.get("client_id"), params.get("redirect_uri")),
  ])
  return {
    lang: langOf(request),
    app: app && { name: app.name, logo: app.logo, color: app.color },
    wayBack: back,
    invited: params.has("invite"),
  }
}

/**
 * Target of the sign-in link in the code email: `/login/verify?email=&code=`,
 * plus what /login had on its URL (the app's authorize request, or `next`).
 * Submits the code, so tapping the link signs the person in without typing.
 *
 * Mail is often read in another browser than the one that asked for the code,
 * and there the app doesn't know the request it started. So a known app is
 * entered by a new sign-in, which works in either; the request itself only
 * resumes for a client with no address of its own (Claude).
 */
export default function LoginVerify({ loaderData }: Route.ComponentProps) {
  const { lang, app } = loaderData
  const t = loginCopy[lang]
  const [params] = useSearchParams()
  const [error, setError] = useState<SignInError | null>(null)
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true

    const email = params.get("email")
    const otp = params.get("code")
    if (!email || !otp) return setError({ code: "OTP_EXPIRED" })

    // The rest of the request goes along (auth-client.ts), so an invite-only
    // app is still asked about; expired, it would fail the whole call.
    dropExpiredSignedQuery()
    authClient.signIn.emailOtp({ email, otp }).then(({ data, error }) => {
      if (error) return setError(error)
      const resumed = (data as { url?: string } | null)?.url
      // Full-document load so the session cookie is sent on the next request.
      window.location.assign(loaderData.wayBack ?? resumed ?? safeNext(params) ?? "/")
    })
  }, [])

  return (
    <Doorway
      lang={lang}
      app={app}
      own={loaderData.invited}
      pose={error ? "stop" : "list"}
      says={error ? t.linkFailed : t.signingIn}
      refuses={!!error}
    >
      {error ? (
        <>
          <p className="text-muted-foreground text-sm">
            {/* A used code reads as a wrong one; on a link nobody mistyped it. */}
            {error.code === "INVALID_OTP" || error.code === "OTP_EXPIRED"
              ? t.linkSpent
              : signInErrorText(t, app?.name ?? null, error)}
          </p>
          <Button
            className="h-11 text-base"
            nativeButton={false}
            render={<a href={`/login${withoutCode(params)}`}>{t.newCode}</a>}
          />
        </>
      ) : (
        <Loader2 className="text-muted-foreground size-5 animate-spin" />
      )}
    </Doorway>
  )
}
