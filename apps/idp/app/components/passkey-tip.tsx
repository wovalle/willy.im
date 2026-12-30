import { useState } from "react"
import { Fingerprint, Loader2 } from "lucide-react"

import { authClient } from "~/lib/auth-client"
import { deviceName } from "~/lib/device-name"
import { signInErrorText, type LoginCopy, type SignInError } from "~/lib/login-copy"
import { Button } from "~/components/ui/button"

const COOKIE = "passkey_tip"

/** They said "not now" in the last month. */
export const tipDismissed = (request: Request) => (request.headers.get("cookie") ?? "").includes(`${COOKIE}=later`)

/** Suggests a passkey to someone who has none: what it is, what they get, and a way to say not now. */
export function PasskeyTip({ t, suggest }: { t: LoginCopy; suggest: boolean }) {
  const [state, setState] = useState<"idle" | "pending" | "added" | "dismissed">("idle")
  const [error, setError] = useState<SignInError | null>(null)
  const errorText = error && signInErrorText(t, null, error, t.passkeyFailed)

  if (state === "added")
    return (
      <p className="text-sm" role="status">
        {t.passkeyAdded}
      </p>
    )
  if (!suggest || state === "dismissed") return null

  async function add() {
    setError(null)
    setState("pending")
    const res = await authClient.passkey.addPasskey({ name: deviceName(navigator.userAgent) ?? undefined })
    if (res?.error) setError(res.error)
    setState(res?.error ? "idle" : "added")
  }

  function later() {
    document.cookie = `${COOKIE}=later; path=/; max-age=${30 * 86_400}; samesite=lax`
    setState("dismissed")
  }

  return (
    <section aria-labelledby="passkey-tip" className="bg-card flex gap-3 rounded-xl p-4 ring-1 ring-foreground/10">
      <Fingerprint className="text-primary mt-0.5 size-6 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="passkey-tip" className="font-medium">
            {t.passkeyTip}
          </h2>
          <p className="text-muted-foreground text-sm">{t.passkeyTipHint}</p>
        </div>
        {errorText ? (
          <p className="text-destructive text-sm" role="alert">
            {errorText}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button className="h-11 px-5 text-base" onClick={add} disabled={state === "pending"}>
            {state === "pending" ? <Loader2 className="size-4 animate-spin" /> : null}
            {t.addPasskey}
          </Button>
          <Button variant="ghost" className="h-11 px-4 text-base" onClick={later} disabled={state === "pending"}>
            {t.notNow}
          </Button>
        </div>
      </div>
    </section>
  )
}
