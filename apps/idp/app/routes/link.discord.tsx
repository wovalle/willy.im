import { Form, Link, redirect } from "react-router"
import { eq, and } from "drizzle-orm"

import type { Route } from "./+types/link.discord"
import * as schema from "~/db/schema"
import { pageTitle } from "~/lib/brand"
import { langOf } from "~/lib/lang"
import { loginCopy, type LoginCopy } from "~/lib/login-copy"
import { Doorway } from "~/components/doorway"
import { Button } from "~/components/ui/button"
import { appContext } from "~/context"

/**
 * Self-service Discord linking.
 *
 * The problem this solves: bender hears from a Discord snowflake and asks the
 * IdP who that is. Until now the only answer was a row a superadmin had typed
 * in by hand, which meant every new person needed Willy at a keyboard. Now
 * bender posts a link to this page, the person signs in and consents, and
 * Discord itself tells us the snowflake — no shared secret to deliver, so the
 * link is safe to post in a channel where other people can read it. Whoever
 * completes the flow links THEIR account and nobody else's.
 *
 * Permissions are deliberately NOT granted here. Linking answers "who is this";
 * what they may do stays an admin's decision in the console. A freshly linked
 * person is known and still has no grants, which is the same place a new member
 * starts.
 */

const PROVIDER = "discord"

/** Better Auth's callback error codes, in words the person can act on; null when they backed out. */
function errorText(t: LoginCopy, code: string): string | null {
  switch (code) {
    case "access_denied":
      return null
    case "unable_to_link_account":
      return t.discordUnverified
    case "account_already_linked_to_different_user":
      return t.discordTaken
    default:
      return `${t.discordFailed} (${code})`
  }
}

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].discordTitle)
}

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const session = await context.services.auth.api.getSession({ headers: request.headers })
  // `next` so the login bounce comes back here rather than dumping them on the
  // console with no idea whether the thing they clicked worked.
  if (!session) throw redirect(`/login?next=${encodeURIComponent("/link/discord")}`)

  const [linked] = await context.db
    .select({ externalId: schema.linkedIdentity.externalId })
    .from(schema.linkedIdentity)
    .where(
      and(
        eq(schema.linkedIdentity.userId, session.user.id),
        eq(schema.linkedIdentity.provider, PROVIDER),
      ),
    )
    .limit(1)

  return {
    lang: langOf(request),
    email: session.user.email,
    linkedId: linked?.externalId ?? null,
    configured: !!context.getAppEnv("DISCORD_CLIENT_ID") && !!context.getAppEnv("DISCORD_CLIENT_SECRET"),
    error: /^\w{1,60}$/.exec(new URL(request.url).searchParams.get("error") ?? "")?.[0] ?? null,
  }
}

export async function action({ request, context: router }: Route.ActionArgs) {
  const context = router.get(appContext)
  const session = await context.services.auth.api.getSession({ headers: request.headers })
  if (!session) throw redirect(`/login?next=${encodeURIComponent("/link/discord")}`)

  // Better Auth hands back the provider URL to bounce to. The callback lands on
  // /auth/callback/discord, writes the `account` row, and the account.create
  // hook (auth.server.ts) mirrors it into linked_identity — then Discord sends
  // the browser to callbackURL, which is this page, now showing the link.
  //
  // The call also sets a signed `state` cookie that the callback compares with
  // the `state` query param. It has to reach the browser, so its Set-Cookie
  // headers ride on our redirect; dropping them fails every attempt with
  // `state_mismatch`.
  const res = await context.services.auth.api.linkSocialAccount({
    body: {
      provider: PROVIDER,
      callbackURL: "/link/discord",
      // Better Auth appends `?error=<code>`, which the loader reads.
      errorCallbackURL: "/link/discord",
    },
    headers: request.headers,
    returnHeaders: true,
  })
  const headers = new Headers()
  for (const cookie of res.headers.getSetCookie()) headers.append("set-cookie", cookie)
  throw redirect(res.response.url, { headers })
}

export default function LinkDiscord({ loaderData }: Route.ComponentProps) {
  const { lang, email, linkedId, configured, error } = loaderData
  const t = loginCopy[lang]
  const problem = error && errorText(t, error)

  return (
    <Doorway lang={lang} app={null} pose={linkedId ? "open" : "list"} says={linkedId ? t.discordDone : t.discordAsk}>
      {problem ? (
        <p className="text-destructive text-sm" role="alert">
          {problem}
        </p>
      ) : null}
      {linkedId ? null : <p className="text-muted-foreground text-sm">{t.discordWhy}</p>}
      <dl className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground shrink-0">{t.discordAccount}</dt>
          <dd className="min-w-0 text-right font-medium break-words">{email}</dd>
        </div>
        {linkedId ? (
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground shrink-0">{t.discordId}</dt>
            <dd className="font-mono">{linkedId}</dd>
          </div>
        ) : null}
      </dl>
      {linkedId ? (
        <>
          <p className="text-muted-foreground text-sm">{t.discordWhy} {t.discordNoAnswer}</p>
          <Button
            variant="outline"
            className="h-11 text-base"
            nativeButton={false}
            render={<Link to="/apps">{t.toApps}</Link>}
          />
        </>
      ) : configured ? (
        <>
          <Form method="post">
            <Button type="submit" className="h-11 w-full text-base">
              {t.discordTitle}
            </Button>
          </Form>
          <Button
            variant="ghost"
            className="h-11 text-base underline decoration-foreground/30 underline-offset-4"
            nativeButton={false}
            render={<Link to="/apps">{t.notNow}</Link>}
          />
        </>
      ) : (
        <p className="text-muted-foreground text-sm">{t.discordOff}</p>
      )}
    </Doorway>
  )
}
