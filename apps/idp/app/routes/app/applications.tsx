import { Link, useRouteLoaderData } from "react-router"

import type { Route } from "./+types/applications"
import type { loader as layoutLoader } from "./layout"
import { UNNAMED_CLIENT } from "~/lib/client-display"
import { consoleContext } from "~/lib/console.server"
import { first } from "~/lib/login-copy"
import { doorsOf, type MyApp } from "~/lib/my-apps.server"
import { day } from "~/lib/day"
import { Greeting } from "~/components/doorway"
import { Mosaic, MosaicApp } from "~/components/mosaic"
import { Row, Rows } from "~/components/rows"
import { appContext } from "~/context"

/** `clientId` is null for an app that is another one at its own address (Ink, in Bender): its settings are that one's. */
type AdminApp = { app: MyApp; clientId: string | null; note: string | null }

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const ctx = await consoleContext(context, request, null, "*")
  const [{ applications }, { clients }] = await Promise.all([
    ctx.services.applications.list(),
    ctx.services.clients.list(),
  ])
  return {
    apps: applications
      .flatMap((application): AdminApp[] => {
        const { own, sites } = doorsOf(application)
        const { clientId, disabled } = application
        return [
          { app: own, clientId, note: disabled ? "Turned off" : null },
          ...sites.map((app) => ({ app, clientId: null, note: `Part of ${own.name}` })),
        ]
      })
      .sort((a, b) => a.app.name.localeCompare(b.app.name)),
    clients,
  }
}

const ALL_APPS = "These are all the apps I look after."
const NO_APPS = "There are no apps yet."

export default function AdminApplications({ loaderData }: Route.ComponentProps) {
  const { apps, clients } = loaderData
  const who = first(useRouteLoaderData<typeof layoutLoader>("routes/app/layout")?.name ?? null)
  const inUse = clients.filter((c) => c.connections)
  const unused = clients.filter((c) => !c.connections)

  return (
    <div className="flex flex-col gap-6">
      <Greeting>{`Hi${who ? `, ${who}` : ""}. ${apps.length ? ALL_APPS : NO_APPS}`}</Greeting>

      {apps.length ? (
        <Mosaic>
          {apps.map(({ app, clientId, note }) => (
            <MosaicApp key={app.href} app={app}>
              {note ? <span className="text-muted-foreground mt-1 text-center text-xs">{note}</span> : null}
              {clientId ? (
                <Link
                  to={`/apps/${clientId}`}
                  className="text-muted-foreground hover:text-foreground flex min-h-11 items-center px-2 text-sm underline underline-offset-4 sm:min-h-9"
                >
                  Settings<span className="sr-only"> of {app.name}</span>
                </Link>
              ) : null}
            </MosaicApp>
          ))}
        </Mosaic>
      ) : null}

      {clients.length > 0 ? (
        <section aria-labelledby="connected" className="mt-2 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="connected" className="text-base font-semibold tracking-tight">
              Claude and other connected programs
            </h2>
            <p className="text-muted-foreground text-sm">
              Someone gave them permission to use an app in their name.
            </p>
          </div>
          <Rows>
            {inUse.map((c) => (
              <ClientRow key={c.clientId} client={c} />
            ))}
          </Rows>
          {unused.length ? (
            <details>
              <summary className="text-muted-foreground flex min-h-11 cursor-pointer items-center text-sm">
                {unused.length} not in use anymore
              </summary>
              <Rows>
                {unused.map((c) => (
                  <ClientRow key={c.clientId} client={c} />
                ))}
              </Rows>
            </details>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

type Client = Route.ComponentProps["loaderData"]["clients"][number]

function ClientRow({ client: c }: { client: Client }) {
  const people = `${c.people} ${c.people === 1 ? "person" : "people"}`
  return (
    <Row
      className="flex-row items-start justify-between"
      title={c.name?.trim() || c.host || UNNAMED_CLIENT}
      actions={<span className="text-muted-foreground text-sm">{c.connections ? people : "Nobody"}</span>}
    >
      {c.name && c.host ? <span>{c.host}</span> : null}
      <span>{c.lastUsedAt ? `Last used ${day(c.lastUsedAt)}` : "Never used"}</span>
    </Row>
  )
}
