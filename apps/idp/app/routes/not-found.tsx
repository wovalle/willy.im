import { data } from "react-router"

import type { Route } from "./+types/not-found"
import { pageTitle } from "~/lib/brand"
import { langOf } from "~/lib/lang"
import { loginCopy } from "~/lib/login-copy"
import { DeadEnd } from "~/components/dead-end"

export function meta({ loaderData }: Route.MetaArgs) {
  return pageTitle(loginCopy[loaderData?.lang ?? "en"].notFoundTitle)
}

/** Any address nothing else answers. */
export function loader({ request }: Route.LoaderArgs) {
  return data({ lang: langOf(request) }, { status: 404 })
}

export default function NotFound({ loaderData }: Route.ComponentProps) {
  return <DeadEnd lang={loaderData.lang} missing />
}
