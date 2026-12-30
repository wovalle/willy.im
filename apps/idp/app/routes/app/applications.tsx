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
import { Door, Hallway } from "~/components/hallway"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table"
import { appContext } from "~/context"

/** `clientId` is null for an app that is another one at its own address (Ink, in Bender): its settings are that one's. */
type AdminDoor = { app: MyApp; clientId: string | null; state: string }

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const ctx = await consoleContext(context, request, null, "*")
  const [{ applications }, { clients }] = await Promise.all([
    ctx.services.applications.list(),
    ctx.services.clients.list(),
  ])
  return {
    doors: applications
      .flatMap((application): AdminDoor[] => {
        const { own, sites } = doorsOf(application)
        const { clientId, disabled, allowSignup } = application
        return [
          { app: own, clientId, state: disabled ? "Turned off" : allowSignup ? "Anyone can join" : "By invitation" },
          ...sites.map((app) => ({ app, clientId: null, state: `Part of ${own.name}` })),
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

const ALL_APPS = "These are all the apps I look after. Which one do I open?"
const NO_APPS = "There are no apps yet. Add the first one."

export default function AdminApplications({ loaderData }: Route.ComponentProps) {
  const { doors, clients } = loaderData
  const who = first(useRouteLoaderData<typeof layoutLoader>("routes/app/layout")?.name ?? null)
  const actionData = useActionData<typeof action>()
  const nav = useNavigation()
  const busy = nav.state !== "idle"
  const created = actionData && "created" in actionData ? actionData.created : null
  const error = actionData && "error" in actionData ? actionData.error : null
  const field = actionData && "field" in actionData ? actionData.field : null
  const uriRef = useRef<HTMLInputElement>(null)
  // null = automatic: open when there's nothing to list, or when a submit
  // produced something to show (validation error, one-time secret).
  const [formOpen, setFormOpen] = useState<boolean | null>(null)
  const showForm = formOpen ?? (!!actionData || doors.length === 0)

  return (
    <div className="flex flex-col gap-6">
      <Hallway
        says={`Hi${who ? `, ${who}` : ""}. ${doors.length ? ALL_APPS : NO_APPS}`}
        doors={doors.map(({ app, clientId, state }) => (
          <Door key={app.href} app={app}>
            <span className="flex flex-col items-center text-center text-xs">
              <span className="text-muted-foreground">{state}</span>
              {clientId ? (
                <Link to={`/apps/${clientId}`} className="py-1.5 font-medium underline underline-offset-4">
                  Settings<span className="sr-only"> of {app.name}</span>
                </Link>
              ) : null}
            </span>
          </Door>
        ))}
      >
        <Button
          variant="outline"
          className="h-11 self-start text-base lg:h-9 lg:text-sm"
          aria-expanded={showForm}
          aria-controls="register-application"
          onClick={() => setFormOpen(!showForm)}
        >
          {showForm ? null : <Plus className="size-4" />}
          {showForm ? "Cancel new app" : "Add an app"}
        </Button>
      </Hallway>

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
                <Input id="name" name="name" placeholder="Invoices" required disabled={busy} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="app">
                  Short name <span className="text-muted-foreground font-normal">(its ID for developers, can't change later)</span>
                </Label>
                <Input id="app" name="app" placeholder="invoices" required disabled={busy} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="redirectUris">Return addresses (redirect URIs)</Label>
              <Input
                id="redirectUris"
                name="redirectUris"
                ref={uriRef}
                placeholder="https://invoices.example.com/api/auth/oauth2/callback/willyim"
                aria-invalid={field === "redirectUris"}
                aria-describedby="redirectUris-help"
                required
                disabled={busy}
              />
              <p id="redirectUris-help" className="text-muted-foreground text-xs">
                Where people land after signing in. Full addresses, separated by spaces or commas.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="logo">Logo (SVG)</Label>
                <Input id="logo" name="logo" type="file" accept=".svg,image/svg+xml" disabled={busy} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="color">Door color</Label>
                <Input id="color" name="color" placeholder="#2447c4" disabled={busy} />
              </div>
            </div>
            <Button type="submit" disabled={busy} className="self-start">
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
        <section aria-labelledby="connected" className="mt-6 flex flex-col gap-4">
          <h2 id="connected" className="text-base font-semibold tracking-tight">
            Connected tools
          </h2>
          <p className="text-muted-foreground -mt-3 text-sm">
            Programs, like Claude, that people let into their apps.
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tool</TableHead>
                <TableHead>People</TableHead>
                <TableHead>Active connections</TableHead>
                <TableHead>Last used</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clients.map((c) => (
                <TableRow key={c.clientId} className={c.connections ? undefined : "text-muted-foreground"}>
                  <TableCell>
                    <span className="font-medium">{c.name?.trim() || c.host || UNNAMED_CLIENT}</span>
                    {c.name && c.host ? (
                      <span className="text-muted-foreground block text-xs">{c.host}</span>
                    ) : null}
                  </TableCell>
                  <TableCell>{c.people}</TableCell>
                  <TableCell>{c.connections || "Not in use"}</TableCell>
                  <TableCell>{c.lastUsedAt ? day(c.lastUsedAt) : "Never"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
    </div>
  )
}
