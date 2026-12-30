import { useRef, useState } from "react"
import { Form, Link, useActionData, useNavigation } from "react-router"
import { ChevronRight, Loader2, Plus } from "lucide-react"

import type { Route } from "./+types/applications"
import { clientDisplayName, UNNAMED_CLIENT } from "~/lib/client-display"
import { attempt, consoleContext, refused } from "~/lib/console.server"
import { fileText, parseUriList } from "~/lib/validate"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card"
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

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const ctx = await consoleContext(context, request, null, "*")
  const [{ applications }, { clients }] = await Promise.all([
    ctx.services.applications.list(),
    ctx.services.clients.list(),
  ])
  return { applications, clients }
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

  if (!name || !app) return { error: "Name and app key are required.", field: !name ? "name" : "app" }
  if (redirectUris.length === 0)
    return { error: "Add at least one redirect URI.", field: "redirectUris" }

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

export default function AdminApplications({ loaderData }: Route.ComponentProps) {
  const { applications, clients } = loaderData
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
  const showForm = formOpen ?? (!!actionData || applications.length === 0)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight">Applications</h1>
        <Button
          variant="outline"
          aria-expanded={showForm}
          aria-controls="register-application"
          onClick={() => setFormOpen(!showForm)}
        >
          <Plus className="size-4" />
          Register application
        </Button>
      </div>

      {showForm ? (
      <Card id="register-application">
        <CardHeader>
          <CardTitle>Register an application</CardTitle>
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
                  App key <span className="text-muted-foreground font-normal">(stable, e.g. invoices)</span>
                </Label>
                <Input id="app" name="app" placeholder="invoices" required disabled={busy} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="redirectUris">Redirect URIs</Label>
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
                Absolute URLs, space- or comma-separated.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="logo">Logo (SVG)</Label>
                <Input id="logo" name="logo" type="file" accept=".svg,image/svg+xml" disabled={busy} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="color">Color</Label>
                <Input id="color" name="color" placeholder="#2447c4" disabled={busy} />
              </div>
            </div>
            <Button type="submit" disabled={busy} className="self-start">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Register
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
                Application created — copy the secret now, it won't be shown again.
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

      {applications.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm">
          No applications yet.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>App key</TableHead>
              <TableHead>Client ID</TableHead>
              <TableHead>Redirects</TableHead>
              <TableHead className="w-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {applications.map((a) => (
              <TableRow key={a.clientId} className="relative">
                <TableCell className="font-medium">
                  {/* Stretched link: the whole row is clickable with real link semantics. */}
                  <Link
                    to={`/apps/${a.clientId}`}
                    className="no-underline after:absolute after:inset-0"
                  >
                    {clientDisplayName(a)}
                  </Link>
                </TableCell>
                <TableCell>
                  {a.app ? <Badge variant="secondary">{a.app}</Badge> : "—"}
                </TableCell>
                <TableCell className="font-mono text-xs">{a.clientId}</TableCell>
                <TableCell className="text-muted-foreground">{a.redirectUris.length}</TableCell>
                <TableCell>
                  <ChevronRight className="text-muted-foreground size-4" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {clients.length > 0 ? (
        <section aria-labelledby="connected" className="mt-6 flex flex-col gap-4">
          <h2 id="connected" className="text-base font-semibold tracking-tight">
            Connected by people
          </h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>People</TableHead>
                <TableHead>Connections</TableHead>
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
                  <TableCell>{c.connections}</TableCell>
                  <TableCell>{c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleDateString() : "Never"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
    </div>
  )
}
