import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
} from "react-router"
import { getLuchy, LuchyScript } from "luchy/react-router"

import type { Route } from "./+types/root"
import { DeadEnd } from "~/components/dead-end"
import { langOf } from "~/lib/lang"
import { loginCopy } from "~/lib/login-copy"
import "./app.css"

export async function loader({ request, context }: Route.LoaderArgs) {
  return {
    lang: langOf(request),
    // The browser script's config, with the request's identity already signed.
    luchy: await getLuchy(context),
  }
}

export const links: Route.LinksFunction = () => [
  {
    rel: "icon",
    href: "/favicon.svg",
    type: "image/svg+xml",
  },
]

export function Layout({ children }: { children: React.ReactNode }) {
  const data = useRouteLoaderData<typeof loader>("root")
  const lang = data?.lang ?? "en"
  return (
    <html lang={lang} className="dark">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#0c1226" />
        <Meta />
        <Links />
      </head>
      <body className="bg-background text-foreground min-h-screen antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:bg-background focus:text-foreground focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:px-3 focus:py-2 focus:text-sm"
        >
          {loginCopy[lang].skip}
        </a>
        {children}
        <ScrollRestoration />
        <Scripts />
        {import.meta.env.PROD && data && <LuchyScript {...data.luchy} />}
      </body>
    </html>
  )
}

export default function App() {
  return <Outlet />
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const lang = useRouteLoaderData<typeof loader>("root")?.lang ?? "en"
  if (isRouteErrorResponse(error))
    return <DeadEnd lang={lang} missing={error.status === 404} detail={error.status === 404 ? undefined : `${error.status}`} />
  const detail = import.meta.env.DEV && error instanceof Error ? error.stack : undefined
  return <DeadEnd lang={lang} missing={false} detail={detail} />
}
