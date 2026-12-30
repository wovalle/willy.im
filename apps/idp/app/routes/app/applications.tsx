import { useRef, useState } from "react"
import { Form, Link, useActionData, useNavigation, useRouteLoaderData } from "react-router"
import { Loader2, Plus } from "lucide-react"

import type { Route } from "./+types/applications"
import type { loader as layoutLoader } from "./layout"
import { UNNAMED_CLIENT } from "~/lib/client-display"
import { attempt, consoleContext, refused } from "~/lib/console.server"
import { first } from "~/lib/login-copy"
import { doorsOf, type MyApp } from "~/lib/my-apps.server"
import { day } from "~/lib/day"
import { fileText, parseUriList } from "~/lib/validate"
import { ColorField } from "~/components/color-field"
import { Greeting } from "~/components/doorway"
import { Mosaic, MosaicApp } from "~/components/mosaic"
import { Row, Rows } from "~/components/rows"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"
import { appContext } from "~/context"

/** Tall enough for a thumb. */
const FIELD = "h-11 sm:h-9"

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

export async function action({ request, context: router }: Route.ActionArgs) {
  const context = router.get(appContext)
  const ctx = await consoleContext(context, request, null, "*")
  const form = await request.formData()

  const name = String(form.get("name") ?? "").trim()
  const app = String(form.get("app") ?? "").trim()
  const redirectUris = parseUriList(String(form.get("redirectUris") ?? ""))
  const color = String(form.get("color") ?? "").trim() || undefined
  const logo = await fileText(form, "logo")

  if (!name || !app) return { error: "Give it a name and a short name.", field: !name ? "name" : "app" }
  if (redirectUris.length === 0)
    return { error: "Add at least one return address.", field: "redirectUris" }

  // The signed-in superadmin becomes the app's first admin (the method's default).
  const created = await attempt(() => ctx.services.applications.register({ name, app, redirectUris, logo, color }))
  if (!refused(created)) return { created }
  const field = /redirect|URL/i.test(created.error)
    ? "redirectUris"
    : /app/i.test(created.error)
      ? "app"
      : "name"
  return { ...created, field }
}

const ALL_APPS = "These are all the apps I look after."
const NO_APPS = "There are no apps yet. Add the first one."

export default function AdminApplications({ loaderData }: Route.ComponentProps) {
  const { apps, clients } = loaderData
  const who = first(useRouteLoaderData<typeof layoutLoader>("routes/app/layout")?.name ?? null)
  const actionData = useActionData<typeof action>()
  const nav = useNavigation()
  const busy = nav.state !== "idle"
  const created = actionData && "created" in actionData ? actionData.created : null
  const error = actionData && "error" in actionData ? actionData.error : null
  const field = actionData && "field" in actionData ? actionData.field : null
  const uriRef = useRef<HTMLTextAreaElement>(null)
  // null = automatic: open when there's nothing to list, or when a submit
  // produced something to show (validation error, one-time secret).
  const [formOpen, setFormOpen] = useState<boolean | null>(null)
  const inUse = clients.filter((c) => c.connections)
  const unused = clients.filter((c) => !c.connections)
  const showForm = formOpen ?? (!!actionData || apps.length === 0)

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

      <Button
        variant="outline"
        className="h-11 text-base sm:h-9 sm:self-start sm:text-sm"
        aria-expanded={showForm}
        aria-controls="register-application"
        onClick={() => setFormOpen(!showForm)}
      >
        {showForm ? null : <Plus className="size-4" />}
        {showForm ? "Cancel new app" : "Add an app"}
      </Button>

      {showForm ? (
      <Card id="register-application">
        <CardHeader>
          <CardTitle>Add an app</CardTitle>
          <CardDescription>So people can enter it through Guachi.</CardDescription>
        </CardHeader>
        <CardContent>
          <Form method="post" encType="multipart/form-data" className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" placeholder="Invoices" required disabled={busy} className={FIELD} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="app">
                  Short name <span className="text-muted-foreground font-normal">(its ID for developers, can't change later)</span>
                </Label>
                <Input id="app" name="app" placeholder="invoices" required disabled={busy} className={FIELD} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="redirectUris">Return addresses (redirect URIs)</Label>
              <textarea
                id="redirectUris"
                name="redirectUris"
                ref={uriRef}
                rows={2}
                placeholder="https://example.com/auth/callback"
                aria-invalid={field === "redirectUris"}
                aria-describedby="redirectUris-help"
                required
                disabled={busy}
                className="border-input placeholder:text-muted-foreground focus-visible:ring-ring/50 aria-invalid:border-destructive w-full rounded-lg border bg-transparent px-2.5 py-2 text-base focus-visible:ring-3 focus-visible:outline-none sm:text-sm"
              />
              <p id="redirectUris-help" className="text-muted-foreground text-xs">
                Where people land after signing in. Full addresses, one per line.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="logo">Logo (SVG)</Label>
                <Input id="logo" name="logo" type="file" accept=".svg,image/svg+xml" disabled={busy} className={`${FIELD} pt-2.5 sm:pt-1.5`} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="color">Color</Label>
                <ColorField id="color" disabled={busy} />
              </div>
            </div>
            <Button type="submit" disabled={busy} className="h-11 text-base sm:h-9 sm:self-start sm:text-sm">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Add app
            </Button>
          </Form>

          {error ? (
            <p role="alert" className="text-destructive mt-3 text-sm">
              {error}
            </p>
          ) : null}
          {created ? (
            <div role="status" className="bg-muted mt-4 rounded-md p-3 text-sm">
              <p className="font-medium">
                App added. Copy the secret now, it won't be shown again.
              </p>
              <dl className="mt-2 font-mono text-xs break-all">
                <div>
                  <dt className="inline">client_id:</dt>{" "}
                  <dd className="inline">{created.clientId}</dd>
                </div>
                <div>
                  <dt className="inline">client_secret:</dt>{" "}
                  <dd className="inline">{created.clientSecret}</dd>
                </div>
              </dl>
            </div>
          ) : null}
        </CardContent>
      </Card>
      ) : null}

      {clients.length > 0 ? (
        <section aria-labelledby="connected" className="mt-2 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="connected" className="text-base font-semibold tracking-tight">
              Claude and other connected programs
            </h2>
            <p className="text-muted-foreground text-sm">
              Someone gave them permission to use an app in their name. They are not apps of yours.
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
