import { useState } from "react"
import { Link, redirect } from "react-router"
import { Loader2 } from "lucide-react"

import type { Route } from "./+types/consent"
import { authClient } from "~/lib/auth-client"
import { pageTitle } from "~/lib/brand"
import { consentClient, openedApps } from "~/lib/consent.server"
import { langOf } from "~/lib/lang"
import { loginCopy, signInErrorText } from "~/lib/login-copy"
import { signedQueryExpired } from "~/lib/oauth-query"
import { wayBack } from "~/lib/way-back.server"
import { Avatar } from "~/components/avatar"
import { Doorway } from "~/components/doorway"
import { Button } from "~/components/ui/button"
import { appContext } from "~/context"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].consentTitle)
}

// The plugin sends the user here with the authorization request on the query
// (client_id, scope, redirect_uri, resource, …, signed). client_id is an opaque
// id, so the client is looked up and named by what it registered.
export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const { search, searchParams: params } = new URL(request.url)
  const session = await context.services.auth.api.getSession({ headers: request.headers })
  if (!session) throw redirect(`/login${search}`)

  const clientId = params.get("client_id")
  const redirectUri = params.get("redirect_uri")
  const [client, opens, back] = await Promise.all([
    consentClient(context, clientId, redirectUri),
    openedApps(context, clientId, params.getAll("resource")),
    wayBack(context, clientId, redirectUri),
  ])
  return {
    lang: langOf(request),
    client,
    opens,
    wayBack: back,
    scopes: (params.get("scope") ?? "").split(/\s+/).filter(Boolean),
    user: {
      id: session.user.id,
      name: session.user.name || null,
      email: session.user.email,
      image: session.user.image ?? null,
    },
    // The same request, answered by another account.
    login: `/login${search}`,
  }
}

const BIG = "h-11 w-full text-base"

/** Where a client installed on the person's own computer (Claude Code) takes its answer. */
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/

export default function Consent({ loaderData }: Route.ComponentProps) {
  const { lang, client, opens, scopes, user, login } = loaderData
  const t = loginCopy[lang]
  const [pending, setPending] = useState<null | "accept" | "deny">(null)
  const [error, setError] = useState<string | null>(null)
  const [cancelled, setCancelled] = useState(false)

  async function decide(accept: boolean) {
    setError(null)
    // Past its expiry the server rejects this decision (see oauth-query.ts), and
    // the app's half of the handshake is as stale. An app with a login of its own
    // starts another one, which comes straight back here to be answered.
    if (signedQueryExpired(window.location.search)) {
      if (accept && loaderData.wayBack) return window.location.assign(loaderData.wayBack)
      setError(t.consentExpired(client.name))
      return
    }
    setPending(accept ? "accept" : "deny")
    try {
      const { data, error } = await authClient.oauth2.consent({ accept })
      // fetch clients receive { redirect: true, url }; the OpenAPI shape calls it redirect_uri.
      const d = data as { url?: string; redirect_uri?: string } | null
      const redirectUri = d?.url ?? d?.redirect_uri
      if (error || !redirectUri) {
        setPending(null)
        setError(signInErrorText(t, client.name, error ?? {}))
        return
      }
      window.location.href = redirectUri
    } catch {
      setPending(null)
      setError(t.failed)
    }
  }

  const sharesName = scopes.includes("profile")
  const from = client.host && LOOPBACK.test(client.host) ? t.thisComputer : (client.host ?? client.name)
  const sharesEmail = scopes.includes("email")
  const shared = [
    ...(sharesName && user.name ? [{ label: t.shareName, value: user.name }] : []),
    ...(sharesEmail ? [{ label: t.shareEmail, value: user.email }] : []),
    ...(sharesName ? [{ label: t.sharePicture, value: <Avatar key="picture" userId={user.id} src={user.image} size={32} /> }] : []),
  ]
  const opened = new Intl.ListFormat(lang).format(opens.map((app) => app.name))
  const alsoKnows = sharesName && sharesEmail ? t.what.both : sharesName ? t.what.name : t.what.email

  if (cancelled)
    return (
      <Doorway lang={lang} app={client} pose="list" says={t.cancelled(client.name)}>
        <p className="text-muted-foreground text-sm">{t.cancelledHint(client.name)}</p>
        <Button className={BIG} onClick={() => setCancelled(false)}>
          {t.register(client.name)}
        </Button>
        <Button variant="outline" className={BIG} nativeButton={false} render={<Link to="/">{t.toApps}</Link>} />
      </Doorway>
    )

  return (
    <Doorway
      lang={lang}
      // What opens, when it's Claude asking for one of the apps.
      app={opens.length === 1 ? opens[0] : client}
      pose="list"
      says={
        opened
          ? t.connectHeading(client.name, opened)
          : t.consentHeading(client.name, user.name, shared.length > 0)
      }
    >
      {opened ? (
        <>
          <p className="text-muted-foreground text-sm">
            {t.connectFrom} <span className="text-foreground font-medium">{from}</span>
          </p>
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <p className="font-medium">{t.connectAsYou(opened)}</p>
            <p className="text-muted-foreground mt-1">
              {scopes.includes("offline_access") ? t.connectReachAway : t.connectReach}
            </p>
          </div>
          {shared.length > 0 ? (
            <p className="text-muted-foreground text-sm">{t.connectAlso(alsoKnows)}</p>
          ) : null}
        </>
      ) : shared.length > 0 ? (
        <dl className="flex flex-col gap-2 text-sm">
          {shared.map(({ label, value }) => (
            <div key={label} className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground shrink-0">{label}</dt>
              <dd className="min-w-0 text-right font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {!opened && sharesEmail ? (
        // The list above already says who they are.
        <a href={login} className="self-end text-sm underline underline-offset-4">
          {t.changeAccount(user.name)}
        </a>
      ) : (
      <div className="flex items-center gap-3 rounded-lg border p-3 text-sm">
        <Avatar userId={user.id} src={user.image} size={32} />
        <div className="min-w-0 flex-1">
          {user.name ? <p className="truncate font-medium">{user.name}</p> : null}
          <p className="text-muted-foreground truncate">{user.email}</p>
        </div>
        <a href={login} className="shrink-0 py-2 underline underline-offset-4">
          {t.changeAccount(user.name)}
        </a>
      </div>
      )}

      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Button className={BIG} onClick={() => decide(true)} disabled={!!pending}>
          {pending === "accept" ? <Loader2 className="size-4 animate-spin" /> : null}
          {opened ? t.connect(client.name) : t.enter(client.name)}
        </Button>
        <Button
          variant="ghost"
          className={`${BIG} underline decoration-foreground/30 underline-offset-4`}
          // Claude expects its answer. One of our apps would only show an error with it,
          // so the person stays here, and its request is left to expire.
          onClick={() => (client.own && !opened ? setCancelled(true) : decide(false))}
          disabled={!!pending}
        >
          {pending === "deny" ? <Loader2 className="size-4 animate-spin" /> : null}
          {t.cancel}
        </Button>
      </div>
      {!client.own && !opened && client.host ? (
        <p className="text-muted-foreground text-center text-xs">{t.back(client.host)}</p>
      ) : null}
      {client.own && !opened ? (
        <p className="text-muted-foreground text-center text-sm">{t.consentOnce}</p>
      ) : null}
    </Doorway>
  )
}
