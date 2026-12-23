import { redirect } from "react-router"

import type { Route } from "./+types/continue"
import { appStartUrl } from "~/lib/way-back.server"
import { appContext } from "~/context"

/** Into the app that brought them here, by a new sign-in it starts (lib/way-back.server.ts). */
export async function loader({ request, context: router }: Route.LoaderArgs) {
  const params = new URL(request.url).searchParams
  const url = await appStartUrl(router.get(appContext), params.get("client_id"), params.get("redirect_uri"))
  throw redirect(url ?? "/")
}
