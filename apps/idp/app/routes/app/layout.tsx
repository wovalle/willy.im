import { Form, Link, Outlet, useLocation } from "react-router"
import { UserCog } from "lucide-react"

import type { Route } from "./+types/layout"
import { consoleContext, consoleLang } from "~/lib/console.server"
import { loginCopy } from "~/lib/login-copy"
import { GuachiMark } from "~/components/guachi-mark"
import { Avatar } from "~/components/avatar"
import { LanguageSwitch } from "~/components/language-switch"
import { BRAND } from "~/lib/brand"
import { cn } from "~/lib/utils"
import { appContext } from "~/context"

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const ctx = await consoleContext(context, request, null)
  // Who is signed in, and the impersonation banner, are properties of the
  // session cookie, not of the caller's authority: they come from the session.
  const session = await context.services.auth.api.getSession({ headers: request.headers })
  return {
    email: session?.user.email ?? null,
    userId: session?.user.id ?? null,
    name: session?.user.name ?? null,
    image: session?.user.image ?? null,
    isAdmin: ctx.caller.isSuperadmin,
    lang: consoleLang(ctx.caller, request),
    // Set on impersonation sessions (Better Auth admin plugin).
    impersonating: !!session?.session.impersonatedBy,
  }
}

export default function ConsoleLayout({ loaderData }: Route.ComponentProps) {
  const { email, userId, name, image, isAdmin, lang, impersonating } = loaderData
  const t = loginCopy[lang]
  const { pathname } = useLocation()

  const links = isAdmin
    ? [
        { to: "/", label: "Apps", active: pathname === "/" || pathname.startsWith("/apps") },
        { to: "/users", label: "People", active: pathname.startsWith("/users") },
      ]
    : [{ to: "/apps", label: t.appsTitle, active: false }]
  const accountActive = pathname.startsWith("/account")

  return (
    <div lang={lang} className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-6 p-4 sm:p-6">
      {impersonating ? (
        <div
          role="status"
          className="bg-amber-500/15 text-amber-700 dark:text-amber-400 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 px-3 py-2 text-sm"
        >
          <span className="flex items-center gap-2">
            <UserCog className="size-4" />
            <span>
              You're acting as <span className="font-medium">{email}</span>. Everything you do is done as them.
            </span>
          </span>
          <Form method="post" action="/impersonation/stop">
            <button
              type="submit"
              className="rounded-md border border-amber-500/50 px-2 py-1 text-xs font-medium hover:bg-amber-500/20"
            >
              Stop acting as them
            </button>
          </Form>
        </div>
      ) : null}
      <header className="flex items-center justify-between gap-4 border-b pb-4">
        <nav className="flex shrink-0 items-center gap-5" aria-label="Primary">
          <Link to="/" className="mr-1 flex items-center gap-2 no-underline">
            <GuachiMark className="text-primary size-7" />
            <span className="font-semibold">{BRAND}</span>
          </Link>
          {links.map((t) => (
            <Link
              key={t.to}
              to={t.to}
              aria-current={t.active ? "page" : undefined}
              className={cn(
                "text-sm no-underline transition-colors",
                t.active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        <Link
          to="/account"
          aria-current={accountActive ? "page" : undefined}
          className={cn(
            "flex min-w-0 items-center gap-2 text-sm no-underline transition-colors",
            accountActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {userId ? <Avatar userId={userId} src={image} size={24} /> : null}
          {/* The name is who you are; the email is only the fallback for an
              account that hasn't set one. */}
          <span className="truncate">{name || email}</span>
          <span className="sr-only">, {t.accountTitle}</span>
        </Link>
      </header>

      <main id="main">
        <Outlet />
      </main>
      {isAdmin ? null : (
        <footer className="mt-auto flex justify-center">
          <LanguageSwitch lang={lang} />
        </footer>
      )}
    </div>
  )
}
