import type { Route } from "./+types/icon"
import { appContext } from "~/context"
import { getApplication } from "~/lib/admin.server"
import { PLAIN_DOOR } from "~/lib/app-icon"
import { renderIcon } from "~/lib/app-icon.server"

/**
 * `GET /icon/:clientId/logo.png` — an app's icon, for the emails (lib/app-icon.ts).
 * Public, like the sign-in page of that client, which shows the same.
 */
export async function loader({ request, params, context: router }: Route.LoaderArgs) {
  const application = await getApplication(router.get(appContext), params.clientId)
  const host = new URL(request.url).searchParams.get("host")
  const look = application?.sites.find((site) => site.host === host) ?? application
  if (!application?.app || !look?.logo) throw new Response("Not found", { status: 404 })

  const png = await renderIcon({ logo: look.logo, color: look.color ?? PLAIN_DOOR })
  return new Response(png as Uint8Array<ArrayBuffer>, {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=604800", "x-content-type-options": "nosniff" },
  })
}
