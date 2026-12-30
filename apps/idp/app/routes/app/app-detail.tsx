import { useEffect, useState, type ReactNode } from "react"
import {
  Form,
  Link,
  redirect,
  useActionData,
  useFetcher,
  useNavigation,
  useSearchParams,
  useSubmit,
} from "react-router"
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  ScrollText,
  Terminal,
  Trash2,
  UserCog,
  Users,
} from "lucide-react"

import type { Route } from "./+types/app-detail"
import { appKeyOf } from "~/lib/admin.server"
import { clientDisplayName } from "~/lib/client-display"
import type { ResourceTypeDecl } from "~/lib/metadata"
import type { ResourceInstance } from "~/lib/resources.server"
import type { Context } from "@willyim/kit"
import { attempt, consoleContext, refused } from "~/lib/console.server"
import {
  APP_PERMISSION_GROUPS,
  APP_PERMISSION_LABELS,
  APP_PERMISSIONS,
  type AppPermission,
  type AppRole,
} from "~/lib/permissions"
import { fileText, parseUriList } from "~/lib/validate"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog"
import { Badge } from "~/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "~/components/ui/breadcrumb"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { cn } from "~/lib/utils"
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
import { day } from "~/lib/day"
import { doorsOf } from "~/lib/my-apps.server"
import { ColorField } from "~/components/color-field"
import { AppIcon } from "~/components/mosaic"
import { Adder, Row, Rows } from "~/components/rows"
import { permissionGroups, permissionName } from "~/lib/permission-name"
import { appContext } from "~/context"

export async function loader({ request, context: router, params }: Route.LoaderArgs) {
  const context = router.get(appContext)
  // Any member holding app:read may open this page, not just IdP superadmins.
  const app = await appKeyOf(context, params.clientId)
  if (!app) throw new Response("Application not found", { status: 404 })
  const ctx = await consoleContext(context, request, app, "app:read")
  // What this caller may do here: the UI decides what to render, and the loader
  // what it can even ask for — each list is gated by its method's permission,
  // and asking without it would 403 a page the caller may otherwise read.
  const permissions = ctx.caller.granted as AppPermission[]
  const may = (permission: AppPermission) => ctx.caller.has(permission)
  const [application, workspaces, people, members, invitations, apiKeys, audit] = await Promise.all([
    ctx.services.applications.get(),
    may("workspace:read") ? ctx.services.workspaces.list().then((r) => r.workspaces) : [],
    may("workspace:read") ? ctx.services.workspaces.people().then((r) => r.people) : [],
    may("member:read") ? ctx.services.members.list().then((r) => r.members) : [],
    may("member:read") ? ctx.services.invitations.list().then((r) => r.invitations) : [],
    may("apikey:read") ? ctx.services.management_keys.list().then((r) => r.keys) : [],
    may("audit:read") ? ctx.services.audit.list({ limit: 20 }).then((r) => r.entries) : [],
  ])
  return {
    application,
    door: doorsOf(application).own,
    workspaces,
    people,
    members,
    invitations,
    apiKeys,
    audit,
    permissions,
    // Impersonation is superadmin-only (users.impersonate), and the button
    // should be honest about it.
    isSuperadmin: ctx.caller.isSuperadmin,
  }
}

/** Tall enough for a thumb, and as wide as the phone. */
const FIELD = "h-11 sm:h-9"
const SUBMIT = "h-11 text-base sm:h-9 sm:self-start sm:text-sm"
const ACTION = "h-11 sm:h-8"

type ActionData = {
  ok?: string
  error?: string
  field?: string
  rotatedSecret?: string
  createdApiKey?: { token: string; prefix: string; name: string }
}

/** One form intent: read the form, call the method, say what happened. */
type Intent = (ctx: Context, form: FormData) => Promise<ActionData | Response>

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim()
const list = (form: FormData, name: string) => form.getAll(name).map(String).filter(Boolean)
const roleOf = (form: FormData) => (text(form, "role") === "admin" ? "admin" : "member")
/** The method's refusal for the form to show, or `ok`. */
const done = async (call: Promise<unknown>, ok: string, field?: string) => {
  const res = await attempt(() => call, field)
  return refused(res) ? res : { ok }
}

/**
 * Every intent the page posts, as the method it calls. Permissions, validation
 * and the audit entry are the method's, so the console and the API can't
 * drift apart.
 */
const intents: Record<string, Intent> = {
  delete: async (ctx) => {
    await ctx.services.applications.delete()
    return redirect("/")
  },
  rotate: async (ctx) => ({ rotatedSecret: (await ctx.services.applications.rotate_secret()).clientSecret }),
  "update-redirects": async (ctx, form) => {
    const redirectUris = parseUriList(text(form, "redirectUris"))
    if (redirectUris.length === 0) return { error: "Add at least one return address.", field: "redirectUris" }
    return done(ctx.services.applications.update({ redirectUris }), "redirects", "redirectUris")
  },
  "update-look": async (ctx, form) =>
    done(
      ctx.services.applications.update({
        name: text(form, "name"),
        logo: await fileText(form, "logo"),
        color: text(form, "color") || null,
      }),
      "look",
      "look",
    ),
  "update-app-metadata": (ctx, form) =>
    done(ctx.services.applications.update({ allowSignup: form.get("allow_signup") === "on" }), "app-metadata"),
  "update-help": (ctx, form) =>
    done(ctx.services.applications.update({ help: text(form, "help") || null }), "help", "help"),
  "add-permission": async (ctx, form) => {
    const value = text(form, "permission")
    const { permissions, resourceTypes } = await ctx.services.applications.get()
    if (!value) return { error: "Enter a permission.", field: "add-permission" }
    if (/\s/.test(value)) return { error: "Permissions can't contain spaces.", field: "add-permission" }
    if (permissions.includes(value)) return { error: `"${value}" is already declared.`, field: "add-permission" }
    // The console edits only the FLAT half of the catalog; resource types are
    // declared by the app itself over the API, so they ride through untouched.
    const next = { permissions: [...permissions, value], resourceTypes }
    return done(ctx.services.catalog.declare(next), "permission-added", "add-permission")
  },
  "remove-permission": async (ctx, form) => {
    const { permissions, resourceTypes } = await ctx.services.applications.get()
    const next = { permissions: permissions.filter((p) => p !== text(form, "permission")), resourceTypes }
    return done(ctx.services.catalog.declare(next), "permission-removed", "add-permission")
  },
  impersonate: async (ctx, form) => {
    const res = await attempt(() => ctx.services.users.impersonate({ userId: text(form, "userId") }))
    if (refused(res)) return res
    const headers = new Headers()
    for (const cookie of res.setCookies) headers.append("set-cookie", cookie)
    // Land on the impersonated user's account; a banner offers "stop".
    return redirect("/account", { headers })
  },
  "create-api-key": async (ctx, form) => {
    const name = text(form, "name")
    const permissions = list(form, "permissions")
    if (!name) return { error: "Give the key a name.", field: "key-name" }
    if (permissions.length === 0) return { error: "Select at least one permission.", field: "key-name" }
    const days = Number(form.get("expiresInDays"))
    const expiresAt =
      Number.isFinite(days) && days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : undefined
    const created = await attempt(
      () => ctx.services.management_keys.mint({ name, permissions, expiresAt }),
      "key-name",
    )
    if (refused(created)) return created
    return { createdApiKey: { token: created.token, prefix: created.prefix, name } }
  },
  "revoke-api-key": (ctx, form) =>
    done(ctx.services.management_keys.revoke({ id: text(form, "keyId") }), "api-key-revoked"),
  "create-workspace": (ctx, form) =>
    done(
      ctx.services.workspaces.create({ name: text(form, "name"), slug: text(form, "slug") }),
      "workspace",
      "ws-name",
    ),
  "invite-member": async (ctx, form) => {
    const res = await attempt(
      () =>
        ctx.services.members.invite({
          email: text(form, "email"),
          role: roleOf(form),
          permissions: list(form, "permissions"),
          productPermissions: list(form, "productPermissions"),
        }),
      "invite-email",
    )
    if (refused(res)) return res
    return { ok: res.result === "added" ? "member-added" : "member-invited" }
  },
  "update-member": (ctx, form) =>
    done(
      ctx.services.members.set_access({
        userId: text(form, "userId"),
        role: roleOf(form),
        permissions: list(form, "permissions"),
        productPermissions: list(form, "productPermissions"),
      }),
      "member-updated",
    ),
  "remove-member": (ctx, form) =>
    done(ctx.services.members.remove({ userId: text(form, "userId") }), "member-removed"),
  "revoke-invite": (ctx, form) =>
    done(ctx.services.invitations.revoke({ id: text(form, "invitationId") }), "invite-revoked"),
  "resend-invite": (ctx, form) =>
    done(ctx.services.invitations.resend({ id: text(form, "invitationId") }), "invite-resent"),
}

export async function action({ request, context: router, params }: Route.ActionArgs) {
  const context = router.get(appContext)
  const app = await appKeyOf(context, params.clientId)
  if (!app) return { error: "This app has no short name yet." } as ActionData
  const ctx = await consoleContext(context, request, app)
  const form = await request.formData()
  const intent = intents[String(form.get("intent"))]
  return intent ? intent(ctx, form) : ({ error: "Unknown action" } as ActionData)
}

export default function AppDetail({ loaderData }: Route.ComponentProps) {
  const { application, workspaces, people, members, invitations, apiKeys, audit, permissions } =
    loaderData
  const catalog = application.permissions
  const appName = clientDisplayName(application)
  // Controls whose intent this caller can't perform are hidden, not disabled: a
  // button that always 403s is a worse lie than no button at all. Read-only
  // content (the lists) still renders for anyone who got past app:read.
  const can = (permission: AppPermission) => permissions.includes(permission)
  const canManageMembers = can("member:manage")
  // Impersonation is superadmin-only regardless of the grant — mirror the
  // service's rule so the button never promises what the action refuses.
  const canImpersonate = can("user:impersonate") && loaderData.isSuperadmin
  const actionData = useActionData<typeof action>()
  const nav = useNavigation()
  const submit = useSubmit()
  const busy = nav.state !== "idle"
  const [confirmOpen, setConfirmOpen] = useState(false)

  const rotatedSecret =
    actionData && "rotatedSecret" in actionData ? actionData.rotatedSecret : null
  const createdApiKey =
    actionData && "createdApiKey" in actionData ? actionData.createdApiKey : null
  const error = actionData && "error" in actionData ? actionData.error : null
  const field = actionData && "field" in actionData ? actionData.field : null
  const memberError =
    error && (field === undefined || field === null) ? error : null

  const [searchParams] = useSearchParams()
  // Section lives in the URL so it survives Form posts (the action returns to the
  // same URL, search params and all) and is deep-linkable.
  const rawSection = searchParams.get("section") ?? "overview"
  const section = LEGACY_SECTIONS[rawSection] ?? rawSection

  const adminCount = members.filter((m) => m.role === "admin").length

  return (
    <div className="flex flex-col gap-6">
      {/* Breadcrumb-as-title: the back link is the trail, the leaf is the h1. */}
      <div className="flex items-center gap-1.5">
        <AppIcon app={loaderData.door} className="mr-1.5 size-9" />
        <Breadcrumb>
          <BreadcrumbList className="items-baseline gap-1.5 text-xl">
            <BreadcrumbItem>
              <BreadcrumbLink
                render={<Link to="/" />}
                className="text-muted-foreground hover:text-foreground text-xl font-semibold tracking-tight no-underline transition-colors"
              >
                Apps
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator className="text-muted-foreground text-xl font-semibold">
              /
            </BreadcrumbSeparator>
          </BreadcrumbList>
        </Breadcrumb>
        <h1 className="text-xl font-semibold tracking-tight">
          {appName}
        </h1>
      </div>

      <SectionTabs active={section} pendingInvites={invitations.length} />

      {section === "overview" ? (
      /* OAuth configuration + app settings — the app's identity and config */
      <section aria-label="Settings">
      <Card>
        <CardHeader>
          <CardTitle>Settings</CardTitle>
          <CardDescription>How it looks, who can enter, where people get help, and the details its developer needs.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <dt className="flex items-center gap-2 text-sm leading-none font-medium select-none">
                Client ID
              </dt>
              <dd className="flex items-center gap-1">
                <code className="bg-muted min-w-0 flex-1 truncate rounded-md px-3 py-2 font-mono text-xs">
                  {application.clientId}
                </code>
                <CopyButton value={application.clientId} label="Copy client ID" />
              </dd>
            </div>
            <div className="flex flex-col gap-1.5">
              <dt className="flex items-center gap-2 text-sm leading-none font-medium select-none">
                Short name
              </dt>
              <dd>
                {application.app ? (
                  <Badge variant="secondary">{application.app}</Badge>
                ) : (
                  <span className="text-muted-foreground text-sm">Not set</span>
                )}
              </dd>
            </div>
          </dl>

          {can("app:update") ? (
          <Form method="post" encType="multipart/form-data" className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="update-look" />
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" defaultValue={application.name ?? ""} required disabled={busy} className={FIELD} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="logo">{application.logo ? "Replace logo (SVG)" : "Logo (SVG)"}</Label>
                <Input id="logo" name="logo" type="file" accept=".svg,image/svg+xml" disabled={busy} className={FIELD} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="color">Color</Label>
                <ColorField id="color" defaultValue={application.color ?? ""} disabled={busy} />
              </div>
            </div>
            {field === "look" && error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="outline" disabled={busy} className={SUBMIT}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Save name, logo and color
            </Button>
          </Form>
          ) : null}

          {can("app:update") ? (
          <Form method="post" className="flex flex-col gap-2 border-t pt-4">
            <input type="hidden" name="intent" value="update-redirects" />
            <Label htmlFor="redirectUris">Return addresses (redirect URIs)</Label>
            <textarea
              id="redirectUris"
              name="redirectUris"
              rows={3}
              defaultValue={application.redirectUris.join("\n")}
              aria-invalid={field === "redirectUris"}
              className="border-input bg-transparent placeholder:text-muted-foreground focus-visible:ring-ring/50 aria-invalid:border-destructive min-h-16 w-full rounded-md border px-3 py-2 font-mono text-xs shadow-xs focus-visible:ring-[3px] focus-visible:outline-none"
              disabled={busy}
            />
            <p className="text-muted-foreground text-xs">Where people land after signing in. Full addresses, one per line.</p>
            {field === "redirectUris" && error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="outline" disabled={busy} className={SUBMIT}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Save addresses
            </Button>
          </Form>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label>Return addresses (redirect URIs)</Label>
              <code className="bg-muted rounded-md px-3 py-2 font-mono text-xs whitespace-pre-wrap">
                {application.redirectUris.join("\n")}
              </code>
            </div>
          )}

          {can("app:update") ? (
          <div className="flex flex-col gap-2 border-t pt-4">
            <Label>Client secret</Label>
            <p className="text-muted-foreground text-xs">
              It can't be shown again. If you replace it, nobody can sign in until the app has the new one.
            </p>
            <Form method="post">
              <input type="hidden" name="intent" value="rotate" />
              <Button type="submit" variant="outline" disabled={busy} className={SUBMIT}>
                {busy ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <KeyRound className="size-4" aria-hidden="true" />
                )}
                Replace secret
              </Button>
            </Form>
            {rotatedSecret ? (
              <dl role="status" className="bg-muted mt-1 rounded-md p-3 text-sm">
                <dt className="font-medium">New secret. Copy it now, it won't be shown again.</dt>
                <dd className="mt-1 font-mono text-xs break-all">client_secret: {rotatedSecret}</dd>
              </dl>
            ) : null}
          </div>
          ) : null}

          {can("app:update") ? (
          <Form method="post" className="flex flex-col gap-2 border-t pt-4">
            <input type="hidden" name="intent" value="update-app-metadata" />
            <Label>Who can enter</Label>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                name="allow_signup"
                defaultChecked={application.allowSignup}
                disabled={busy}
                className="size-5 shrink-0"
              />
              Anyone can join, without an invitation
            </label>
            {field === "app-metadata" && error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="outline" disabled={busy} className={SUBMIT}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Save who can enter
            </Button>
          </Form>
          ) : (
            <div className="flex flex-col gap-1.5 border-t pt-4">
              <Label>Who can enter</Label>
              <p className="text-muted-foreground text-sm">
                {application.allowSignup ? "Anyone can join." : "By invitation."}
              </p>
            </div>
          )}

          {can("app:update") ? (
          <Form method="post" className="flex flex-col gap-2 border-t pt-4">
            <input type="hidden" name="intent" value="update-help" />
            <Label htmlFor="help">Help contact</Label>
            <Input
              id="help"
              name="help"
              placeholder="help@example.com or https://example.com/help"
              defaultValue={application.help ?? ""}
              aria-invalid={field === "help"}
              aria-describedby="help-hint"
              disabled={busy}
              className={FIELD}
            />
            <p id="help-hint" className="text-muted-foreground text-xs">
              An email or a page. Someone who can't get in sees it as a button, so anyone can see it.
            </p>
            {field === "help" && error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="outline" disabled={busy} className={SUBMIT}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Save help contact
            </Button>
          </Form>
          ) : null}
        </CardContent>
      </Card>
      </section>
      ) : null}

      {section === "workspaces" ? (
      /* Workspaces */
      <section aria-label="Workspaces">
      <Card>
        <CardHeader>
          <CardTitle>Workspaces</CardTitle>
          <CardDescription>Separate spaces inside this app, each with its own people.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {workspaces.length === 0 ? (
            <p className="text-muted-foreground text-sm">No workspaces yet.</p>
          ) : (
            <Rows>
              {workspaces.map((w) => (
                <Row key={w.id} title={w.name}>
                  <span>
                    <span className="font-mono text-xs">{w.slug}</span> · since {day(w.createdAt)}
                  </span>
                </Row>
              ))}
            </Rows>
          )}

          {can("workspace:create") ? (
          <Form
            key={workspaces.length}
            method="post"
            aria-labelledby="add-workspace"
            className="flex flex-col gap-3 border-t pt-4"
          >
            <input type="hidden" name="intent" value="create-workspace" />
            <h3 id="add-workspace" className="font-medium">
              Add a workspace
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ws-name">Name</Label>
                <Input id="ws-name" name="name" placeholder="Acme Corp" required disabled={busy} className={FIELD} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ws-slug">Short name (slug)</Label>
                <Input
                  id="ws-slug"
                  name="slug"
                  placeholder="acme"
                  autoCapitalize="none"
                  required
                  disabled={busy}
                  className={FIELD}
                />
              </div>
            </div>
            {field === "ws-name" && error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={busy || !application.app} className={SUBMIT}>
              {busy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-4" aria-hidden="true" />
              )}
              Add workspace
            </Button>
          </Form>
          ) : null}
        </CardContent>
      </Card>
      </section>
      ) : null}

      {section === "members" ? (
      /* App access — admins & members (IdP-level) */
      <section aria-label="Members">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="text-muted-foreground size-4" aria-hidden="true" />
            Members
          </CardTitle>
          <CardDescription>
            The app's admins can do everything here. Members can do only what you tick. Someone Guachi already knows
            is added right away; anyone else gets an invitation by email.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {memberError ? (
            <p role="alert" className="text-destructive text-sm">
              {memberError}
            </p>
          ) : null}

          {members.length === 0 ? (
            <p className="text-muted-foreground text-sm">No members yet.</p>
          ) : (
            <Rows>
              {members.map((m) => (
                <MemberRow
                  key={m.userId}
                  member={m}
                  busy={busy}
                  appName={appName}
                  catalog={catalog}
                  clientId={application.clientId}
                  resourceTypes={application.resourceTypes}
                  canManage={canManageMembers}
                  canImpersonate={canImpersonate}
                />
              ))}
            </Rows>
          )}

          {can("member:invite") ? (
            <Adder key={members.length + invitations.length} label="Add a member" open={field === "invite-email"}>
              <InviteMemberForm
                busy={busy}
                error={field === "invite-email" ? (error ?? null) : null}
                appName={appName}
                catalog={catalog}
                clientId={application.clientId}
                resourceTypes={application.resourceTypes}
              />
            </Adder>
          ) : null}

          {invitations.length > 0 ? (
            <div className="flex flex-col gap-2">
              <h3 className="font-medium">Invited, not in yet</h3>
              <Rows>
                {invitations.map((inv) => {
                  const expired = new Date(inv.expiresAt).getTime() < Date.now()
                  return (
                    <Row
                      key={inv.id}
                      title={
                        <>
                          <span className="min-w-0 break-words">{inv.email}</span>
                          {inv.role === "admin" ? <Badge variant="outline">Admin</Badge> : null}
                          {expired ? <Badge variant="destructive">Expired</Badge> : null}
                        </>
                      }
                      actions={
                        can("member:invite") ? (
                          <>
                            <Form method="post" className="contents">
                              <input type="hidden" name="intent" value="resend-invite" />
                              <input type="hidden" name="invitationId" value={inv.id} />
                              <Button type="submit" variant="outline" disabled={busy} className={ACTION}>
                                Send again
                              </Button>
                            </Form>
                            <Form method="post" className="contents">
                              <input type="hidden" name="intent" value="revoke-invite" />
                              <input type="hidden" name="invitationId" value={inv.id} />
                              <Button
                                type="submit"
                                variant="ghost"
                                disabled={busy}
                                className={`${ACTION} text-destructive`}
                              >
                                Cancel invitation
                              </Button>
                            </Form>
                          </>
                        ) : null
                      }
                    >
                      <span>
                        {expired ? "Expired" : "Expires"} {day(inv.expiresAt)}
                      </span>
                    </Row>
                  )
                })}
              </Rows>
            </div>
          ) : null}
        </CardContent>
      </Card>
      </section>
      ) : null}

      {section === "keys" ? (
      /* API keys — scoped management-API credentials */
      <section aria-label="API keys">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Terminal className="text-muted-foreground size-4" aria-hidden="true" />
            API keys
          </CardTitle>
          <CardDescription>
            They let a program manage this app here, with the permissions you pick. It sends the key as{" "}
            <code className="font-mono text-xs">Authorization: Bearer &lt;key&gt;</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {createdApiKey ? (
            <dl role="status" className="bg-muted rounded-md p-3 text-sm">
              <dt className="font-medium">
                Key "{createdApiKey.name}" created. Copy it now, it won't be shown again.
              </dt>
              <dd className="mt-1 font-mono text-xs break-all">{createdApiKey.token}</dd>
            </dl>
          ) : null}

          {!can("apikey:read") ? (
            // The loader skips the query without apikey:read, so an empty list
            // here would read as "none exist" rather than "you can't see them".
            <p className="text-muted-foreground text-sm">
              You don't have permission to view this app's API keys.
            </p>
          ) : apiKeys.length === 0 ? (
            <p className="text-muted-foreground text-sm">No API keys yet.</p>
          ) : (
            <Rows>
              {apiKeys.map((k) => (
                <ApiKeyRow key={k.id} apiKey={k} busy={busy} canRevoke={can("apikey:revoke")} />
              ))}
            </Rows>
          )}

          {can("apikey:create") ? (
            <Adder key={apiKeys.length} label="Create a key" open={field === "key-name"}>
              <CreateApiKeyForm
                busy={busy}
                error={field === "key-name" ? (error ?? null) : null}
                disabled={!application.app}
              />
            </Adder>
          ) : null}
        </CardContent>
      </Card>
      </section>
      ) : null}

      {section === "members" ? (
      /* People (derived from workspace membership) */
      <section aria-label="People">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="text-muted-foreground size-4" aria-hidden="true" />
            People in workspaces
          </CardTitle>
          <CardDescription>Everyone who belongs to a workspace of this app.</CardDescription>
        </CardHeader>
        <CardContent>
          {people.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nobody is in a workspace yet.</p>
          ) : (
            <Rows>
              {people.map((p, i) => (
                <Row
                  key={`${p.email}-${p.workspace}-${i}`}
                  title={
                    <>
                      <span className="min-w-0 break-words">{p.email}</span>
                      <Badge variant="secondary">{p.role}</Badge>
                    </>
                  }
                >
                  <span>In {p.workspace}</span>
                </Row>
              ))}
            </Rows>
          )}
        </CardContent>
      </Card>
      </section>
      ) : null}

      {section === "activity" ? (
      /* Recent activity — audit trail */
      <section aria-label="Activity">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ScrollText className="text-muted-foreground size-4" aria-hidden="true" />
            Recent activity
          </CardTitle>
          <CardDescription>Changes to members, keys and workspaces, and who made them.</CardDescription>
        </CardHeader>
        <CardContent>
          {audit.length === 0 ? (
            <p className="text-muted-foreground text-sm">No activity yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Change</TableHead>
                  <TableHead>On</TableHead>
                  <TableHead>By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {audit.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="text-muted-foreground text-xs whitespace-nowrap">
                      {new Date(`${e.createdAt.replace(" ", "T")}Z`).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{e.operation}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground font-mono text-xs">
                      {e.tableName}
                      {e.rowId ? <span className="opacity-60"> · {e.rowId.slice(0, 8)}…</span> : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground font-mono text-xs break-all">
                      {e.actor ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      </section>
      ) : null}

      {section === "overview" && can("app:delete") ? (
      /* Danger zone */
      <section aria-label="Delete">
      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-destructive">Delete this app</CardTitle>
          <CardDescription>Nobody will be able to sign in to it through Guachi.</CardDescription>
        </CardHeader>
        <CardContent>
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogTrigger render={<Button variant="destructive">Delete from Guachi</Button>} />
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete {appName}?</AlertDialogTitle>
                <AlertDialogDescription>
                  Nobody will be able to sign in to it, starting now. The app and its data aren't touched.
                  This can't be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => {
                    setConfirmOpen(false)
                    submit({ intent: "delete" }, { method: "post" })
                  }}
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardContent>
      </Card>
      </section>
      ) : null}

      {section === "access" ? (
        <section aria-label="Permissions">
        <PermissionsCatalog
          appName={appName}
          catalog={catalog}
          resourceTypes={application.resourceTypes}
          members={members}
          adminCount={adminCount}
          busy={busy}
          hasApp={!!application.app}
          canEdit={can("app:update")}
          addError={field === "add-permission" ? (error ?? null) : null}
        />
        </section>
      ) : null}
    </div>
  )
}

const SECTIONS = [
  { id: "overview", label: "Settings" },
  { id: "members", label: "Members" },
  { id: "access", label: "Permissions" },
  { id: "workspaces", label: "Workspaces" },
  { id: "keys", label: "API keys" },
  { id: "activity", label: "Activity" },
] as const

/** Legacy `?section=` ids from the pre-rename console, mapped to their new homes. */
const LEGACY_SECTIONS: Record<string, string> = {
  config: "overview",
  permissions: "access",
  "api-keys": "keys",
}

/** Top-level section switcher. Reads and writes the URL `?section=` param. */
function SectionTabs({ active, pendingInvites }: { active: string; pendingInvites: number }) {
  return (
    <div className="border-foreground/10 -mt-2 border-b">
      <nav className="-mb-px flex gap-0.5 overflow-x-auto" aria-label="Sections">
        {SECTIONS.map((s) => {
          const isActive = active === s.id
          return (
            <Link
              key={s.id}
              to={`?section=${s.id}`}
              replace
              preventScrollReset
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap no-underline transition-colors",
                isActive
                  ? "border-foreground text-foreground"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {s.label}
              {s.id === "members" && pendingInvites > 0 ? (
                <Badge variant="secondary" className="ml-0.5">
                  {pendingInvites}
                </Badge>
              ) : null}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}

/**
 * The app's own permissions (its product-permission catalog): the vocabulary its
 * code checks. Members get a subset, which rides in the id_token's permissions
 * claim. Adding and removing persist immediately.
 */
function PermissionsCatalog({
  appName,
  catalog,
  resourceTypes,
  members,
  adminCount,
  busy,
  hasApp,
  canEdit,
  addError,
}: {
  appName: string
  catalog: string[]
  resourceTypes: ResourceTypeDecl[]
  members: Array<{ role: "admin" | "member"; productPermissions: string[] | null }>
  adminCount: number
  busy: boolean
  hasApp: boolean
  /** app:update — without it the catalog is readable but not editable. */
  canEdit: boolean
  addError: string | null
}) {
  // Admins implicitly hold the whole catalog; members hold what they're granted.
  const holders = (granted: (p: string) => boolean) =>
    adminCount + members.filter((m) => m.role === "member" && (m.productPermissions ?? []).some(granted)).length
  const people = (count: number) => (count === 0 ? "Nobody has it" : `${count} ${count === 1 ? "person has" : "people have"} it`)

  return (
    <Card>
      <CardHeader>
        <CardTitle>What people can do in {appName}</CardTitle>
        <CardDescription>
          {appName} asks Guachi what each person may do, and this is the list it knows. You choose who gets each one
          in Members. The app's admins always have them all.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {catalog.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {hasApp
              ? `${appName} has no permissions, so everyone who gets in can do the same.`
              : "This app has no short name yet, so it can't have permissions."}
          </p>
        ) : (
          permissionGroups(catalog).map((group) => (
            <div key={group.name} className="flex flex-col gap-2">
              {group.name ? <h3 className="font-medium">{group.name}</h3> : null}
              <Rows>
                {group.keys.map((p) => {
                  const count = holders((granted) => granted === p)
                  return (
                    <Row
                      key={p}
                      className="flex-row items-center"
                      title={permissionName(p)}
                      actions={canEdit ? <RemovePermission permission={p} holders={count} busy={busy} /> : null}
                    >
                      <code className="font-mono text-xs break-all">{p}</code>
                      <span className="text-xs">{people(count)}</span>
                    </Row>
                  )
                })}
              </Rows>
            </div>
          ))
        )}

        {resourceTypes.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="font-medium">One by one</h3>
            <p className="text-muted-foreground text-sm">
              {appName} has things you can share one at a time, like a single chat. You pick which ones in Members.
            </p>
            <Rows>
              {resourceTypes.map((t) => (
                <Row key={t.type} title={t.label}>
                  <code className="font-mono text-xs break-all">{t.type}:…</code>
                  <span className="text-xs">{people(holders((granted) => granted.startsWith(`${t.type}:`)))}</span>
                </Row>
              ))}
            </Rows>
          </div>
        ) : null}

        {canEdit && hasApp ? (
          <Form
            key={catalog.length}
            method="post"
            aria-labelledby="new-permission"
            className="flex flex-col gap-2 border-t pt-4"
          >
            <input type="hidden" name="intent" value="add-permission" />
            <h3 id="new-permission" className="font-medium">
              Add a new permission
            </h3>
            <p id="add-permission-hint" className="text-muted-foreground text-sm">
              Only when {appName}'s code already checks for it. Write its key exactly as the code has it.
            </p>
            <Label htmlFor="add-permission" className="mt-1">
              Key
            </Label>
            <Input
              id="add-permission"
              name="permission"
              placeholder="invoices:write"
              autoCapitalize="none"
              required
              aria-invalid={!!addError}
              aria-describedby="add-permission-hint"
              disabled={busy}
              className={`${FIELD} font-mono`}
            />
            {addError ? (
              <p role="alert" className="text-destructive text-sm">
                {addError}
              </p>
            ) : null}
            <Button type="submit" disabled={busy} className={`${SUBMIT} mt-1`}>
              {busy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-4" aria-hidden="true" />
              )}
              Add permission
            </Button>
          </Form>
        ) : null}
      </CardContent>
    </Card>
  )
}

/** Takes a permission off the app, and asks first when someone would lose it. */
function RemovePermission({ permission, holders, busy }: { permission: string; holders: number; busy: boolean }) {
  const submit = useSubmit()
  const remove = () => submit({ intent: "remove-permission", permission }, { method: "post" })
  const button = (
    <Button
      variant="ghost"
      size="icon"
      className="text-muted-foreground hover:text-destructive size-11"
      disabled={busy}
      aria-label={`Remove ${permission}`}
      onClick={holders ? undefined : remove}
    >
      <Trash2 className="size-4" aria-hidden="true" />
    </Button>
  )
  if (!holders) return button
  return (
    <AlertDialog>
      <AlertDialogTrigger render={button} />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove "{permissionName(permission)}"?</AlertDialogTitle>
          <AlertDialogDescription>
            {holders} {holders === 1 ? "person has" : "people have"} this permission, and will lose it. You can add it
            again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={remove}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Copy-to-clipboard icon button with a transient checkmark. */
function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="shrink-0"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          // clipboard unavailable; no-op
        }
      }}
    >
      {copied ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
      <span className="sr-only">{label}</span>
    </Button>
  )
}

const selectClass =
  "border-input bg-transparent focus-visible:ring-ring/50 h-11 w-full rounded-lg border px-2.5 text-base shadow-xs sm:h-9 sm:text-sm focus-visible:ring-[3px] focus-visible:outline-none"

/** Checkboxes for a permission catalog. `name` is the form field the values post under. */
function PermissionPicker({
  name,
  options,
  labels,
  groups,
  selected,
  disabled,
}: {
  name: string
  options: readonly string[]
  /** What each one means, when it is one of ours; an app's own are read from their keys. */
  labels?: Record<string, string>
  groups?: Record<string, string>
  selected: string[]
  disabled?: boolean
}) {
  if (options.length === 0)
    return <p className="text-muted-foreground text-sm">This app has no permissions of its own.</p>
  return (
    <div className="flex flex-col gap-4">
      {permissionGroups(options).map((group) => (
        <fieldset key={group.name} className="grid gap-x-6 sm:grid-cols-2">
          {group.name ? (
            <legend className="mb-1 text-sm font-medium">{groups?.[group.name] ?? group.name}</legend>
          ) : null}
          {group.keys.map((p) => (
            <CheckRow key={p} name={name} value={p} checked={selected.includes(p)} disabled={disabled}>
              <span>{labels?.[p] ?? permissionName(p)}</span>
              <span className="text-muted-foreground font-mono text-xs break-all">{p}</span>
            </CheckRow>
          ))}
        </fieldset>
      ))}
    </div>
  )
}

/** One checkbox, with room for a thumb. */
function CheckRow(props: { name: string; value: string; checked: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-sm">
      <input
        type="checkbox"
        name={props.name}
        value={props.value}
        defaultChecked={props.checked}
        disabled={props.disabled}
        className="mt-0.5 size-5 shrink-0"
      />
      <span className="flex min-w-0 flex-col">{props.children}</span>
    </label>
  )
}

/** What a member may do: in the app, and in Guachi. The same for a new one and for one being changed. */
function MemberAccess({
  appName,
  catalog,
  clientId,
  resourceTypes,
  role,
  onRole,
  permissions,
  productPermissions,
  disabled,
}: {
  appName: string
  catalog: string[]
  clientId: string
  resourceTypes: ResourceTypeDecl[]
  role: AppRole
  onRole: (role: AppRole) => void
  permissions: string[]
  productPermissions: string[]
  disabled: boolean
}) {
  return (
    <>
      <label className="flex flex-col gap-1.5 text-sm font-medium sm:max-w-60">
        Role
        <select
          name="role"
          value={role}
          onChange={(e) => onRole(e.target.value as AppRole)}
          disabled={disabled}
          className={`${selectClass} font-normal`}
        >
          <option value="member">Member</option>
          <option value="admin">Admin</option>
        </select>
      </label>
      {role === "member" ? (
        <>
          <div className="flex flex-col gap-2">
            <h4 className="text-sm font-medium">What they can do in {appName}</h4>
            <PermissionPicker name="productPermissions" options={catalog} selected={productPermissions} disabled={disabled} />
            {resourceTypes.map((t) => (
              <ResourcePicker
                key={t.type}
                name="productPermissions"
                clientId={clientId}
                type={t}
                selected={productPermissions}
                disabled={disabled}
              />
            ))}
          </div>
          <details className="border-t pt-2" open={permissions.length > 0}>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">
              Let them manage {appName} here in Guachi (optional)
            </summary>
            <div className="pt-2">
              <PermissionPicker
                name="permissions"
                options={APP_PERMISSIONS}
                labels={APP_PERMISSION_LABELS}
                groups={APP_PERMISSION_GROUPS}
                selected={permissions}
                disabled={disabled}
              />
            </div>
          </details>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">Admins can do everything, in {appName} and here.</p>
      )}
    </>
  )
}

/**
 * Per-instance grants for ONE declared resource type. The IdP holds no
 * instances, so the list is fetched live from the app through
 * `/apps/:clientId/resources` and every checkbox posts the composed
 * `<type>:<id>` under the same `productPermissions` field the flat picker uses —
 * the form mechanics don't change, only what can appear in them.
 */
function ResourcePicker({
  name,
  clientId,
  type,
  selected,
  disabled,
}: {
  name: string
  clientId: string
  type: ResourceTypeDecl
  /** The member's FULL productPermissions — flat entries and composed grants. */
  selected: string[]
  disabled?: boolean
}) {
  const fetcher = useFetcher<{
    resources?: ResourceInstance[]
    error?: string
    detail?: string
  }>()
  const [filter, setFilter] = useState("")

  const url = `/apps/${clientId}/resources?type=${encodeURIComponent(type.type)}`
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data === undefined) fetcher.load(url)
  }, [fetcher, url])

  // `composeScope` lives in scopes.server.ts, which reaches server-only code
  // (resources.server → auth) — importing it here would drag that into the
  // client bundle, so the one-line template is inlined instead. Keep the two in
  // step: `<type>:<id>`.
  const compose = (id: string) => `${type.type}:${id}`

  const resources = fetcher.data?.resources
  const listed = new Set((resources ?? []).map((r) => compose(r.id)))
  const held = selected.filter((s) => s.startsWith(`${type.type}:`))
  // Grants the member holds that the app no longer lists still have to render,
  // checked — unchecking one is the only way to take it away, and a grant that
  // isn't in the form at all would be dropped by the next save. While the list
  // is loading (or failed) EVERY held grant is in this bucket, but only a
  // successful listing proves one is gone, so the badge waits for that.
  const orphans = resources ? held.filter((s) => !listed.has(s)) : held
  const orphansAreGone = resources !== undefined

  const needle = filter.trim().toLowerCase()
  const visible = (resources ?? []).filter(
    (r) =>
      !needle ||
      r.label.toLowerCase().includes(needle) ||
      (r.description ?? "").toLowerCase().includes(needle) ||
      r.id.toLowerCase().includes(needle),
  )

  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-muted-foreground flex flex-wrap items-baseline gap-1.5 text-xs">
        {type.label}
        <span className="font-mono">· {type.type}</span>
      </Label>

      {fetcher.data === undefined ? (
        <p className="text-muted-foreground text-xs">Loading…</p>
      ) : fetcher.data.error ? (
        <p role="alert" className="text-destructive text-xs">
          Couldn't load {type.label} from the app: {fetcher.data.detail ?? fetcher.data.error}
        </p>
      ) : (
        <>
          {(resources ?? []).length > 8 ? (
            <Input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={`Filter ${type.label}…`}
              aria-label={`Filter ${type.label}`}
              disabled={disabled}
              className={FIELD}
            />
          ) : null}
          {(resources ?? []).length === 0 ? (
            <p className="text-muted-foreground text-xs">
              The app lists no {type.label}s right now.
            </p>
          ) : (
            <fieldset className="flex max-h-72 flex-col overflow-y-auto">
              {visible.map((r) => {
                const value = compose(r.id)
                return (
                  <CheckRow key={value} name={name} value={value} checked={selected.includes(value)} disabled={disabled}>
                    <span>{r.label}</span>
                    {r.description ? <span className="text-muted-foreground text-xs">{r.description}</span> : null}
                    <span className="text-muted-foreground font-mono text-xs break-all">{r.id}</span>
                  </CheckRow>
                )
              })}
            </fieldset>
          )}
        </>
      )}

      {orphans.length > 0 ? (
        <fieldset className="flex flex-col">
          {orphans.map((value) => (
            <CheckRow key={value} name={name} value={value} checked disabled={disabled}>
              <span className="font-mono text-xs break-all">{value}</span>
              {orphansAreGone ? <span className="text-muted-foreground text-xs">Not in the app anymore</span> : null}
            </CheckRow>
          ))}
        </fieldset>
      ) : null}
    </div>
  )
}

/** Invite by email: existing user → added now; new email → invitation sent. */
function InviteMemberForm({
  busy,
  error,
  ...app
}: {
  busy: boolean
  error: string | null
  appName: string
  catalog: string[]
  clientId: string
  resourceTypes: ResourceTypeDecl[]
}) {
  const [role, setRole] = useState<AppRole>("member")
  return (
    <Form method="post" className="flex flex-col gap-5">
      <input type="hidden" name="intent" value="invite-member" />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="invite-email">Email</Label>
        <Input
          id="invite-email"
          name="email"
          type="email"
          placeholder="friend@example.com"
          required
          aria-invalid={!!error}
          disabled={busy}
          className={FIELD}
        />
      </div>
      <MemberAccess {...app} role={role} onRole={setRole} permissions={[]} productPermissions={[]} disabled={busy} />
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <Button type="submit" className={SUBMIT} disabled={busy}>
        {busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <Plus className="size-4" aria-hidden="true" />
        )}
        Add member
      </Button>
    </Form>
  )
}

type MemberRowData = {
  userId: string
  email: string
  name: string | null
  role: "admin" | "member"
  permissions: string[] | null
  productPermissions: string[] | null
}

/** A member, and the same row open to change what they may do. */
function MemberRow({
  member,
  busy,
  canManage,
  canImpersonate,
  ...app
}: {
  member: MemberRowData
  busy: boolean
  appName: string
  catalog: string[]
  clientId: string
  resourceTypes: ResourceTypeDecl[]
  canManage: boolean
  canImpersonate: boolean
}) {
  const submit = useSubmit()
  const [editing, setEditing] = useState(false)
  const [role, setRole] = useState<AppRole>(member.role)
  const count = (held: string[] | null, where: string) => (held?.length ? [`${held.length} in ${where}`] : [])
  const access = [...count(member.productPermissions, app.appName), ...count(member.permissions, "Guachi")]

  if (editing) {
    return (
      <li className="p-3 sm:p-4">
        <Form method="post" className="flex flex-col gap-5" onSubmit={() => setEditing(false)}>
          <input type="hidden" name="intent" value="update-member" />
          <input type="hidden" name="userId" value={member.userId} />
          <h3 className="font-medium break-words">{member.email}</h3>
          <MemberAccess
            {...app}
            role={role}
            onRole={setRole}
            permissions={member.permissions ?? []}
            productPermissions={member.productPermissions ?? []}
            disabled={busy}
          />
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button type="submit" disabled={busy} className="h-11 sm:h-9">
              Save
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              className="h-11 sm:h-9"
              onClick={() => {
                setRole(member.role)
                setEditing(false)
              }}
            >
              Cancel
            </Button>
          </div>
        </Form>
      </li>
    )
  }

  return (
    <Row
      title={
        <>
          <span className="min-w-0 break-words">{member.name || member.email}</span>
          {member.role === "admin" ? <Badge variant="outline">Admin</Badge> : null}
        </>
      }
      actions={
        <>
          {canManage ? (
            <Button type="button" variant="outline" className={ACTION} disabled={busy} onClick={() => setEditing(true)}>
              Change access<span className="sr-only"> of {member.email}</span>
            </Button>
          ) : null}
          {canImpersonate ? (
            <Button
              type="button"
              variant="ghost"
              className={ACTION}
              disabled={busy}
              onClick={() => submit({ intent: "impersonate", userId: member.userId }, { method: "post" })}
            >
              <UserCog className="size-4" aria-hidden="true" />
              Act as them
              <span className="sr-only"> ({member.email})</span>
            </Button>
          ) : null}
          {canManage ? (
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button variant="ghost" className={`${ACTION} text-destructive`} disabled={busy}>
                    <Trash2 className="size-4" aria-hidden="true" />
                    Remove
                  </Button>
                }
              />
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove {member.email}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    They lose their access to {app.appName}. You can invite them again later.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => submit({ intent: "remove-member", userId: member.userId }, { method: "post" })}
                  >
                    Remove
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
        </>
      }
    >
      {member.name ? <span className="break-all">{member.email}</span> : null}
      <span>
        {member.role === "admin" ? "Can do everything" : access.length ? `Permissions: ${access.join(", ")}` : "No permissions"}
      </span>
    </Row>
  )
}

/** Mint a scoped API key: name + permission set + optional expiry. */
function CreateApiKeyForm({ busy, error, disabled }: { busy: boolean; error: string | null; disabled: boolean }) {
  return (
    <Form method="post" className="flex flex-col gap-5">
      <input type="hidden" name="intent" value="create-api-key" />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="key-name">Name</Label>
          <Input
            id="key-name"
            name="name"
            placeholder="The program that will use it"
            required
            aria-invalid={!!error}
            disabled={busy || disabled}
            className={FIELD}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="key-expiry">Stops working</Label>
          <select id="key-expiry" name="expiresInDays" disabled={busy || disabled} className={selectClass}>
            <option value="0">Never</option>
            <option value="30">In 30 days</option>
            <option value="90">In 90 days</option>
            <option value="365">In a year</option>
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">What it can do in Guachi</h4>
        <PermissionPicker
          name="permissions"
          options={APP_PERMISSIONS}
          labels={APP_PERMISSION_LABELS}
          groups={APP_PERMISSION_GROUPS}
          selected={[]}
          disabled={busy || disabled}
        />
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <Button type="submit" className={SUBMIT} disabled={busy || disabled}>
        {busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <Plus className="size-4" aria-hidden="true" />
        )}
        Create key
      </Button>
    </Form>
  )
}

type ApiKeyRowData = {
  id: string
  name: string
  prefix: string
  permissions: string[]
  status: "active" | "expired" | "revoked"
  lastUsedAt: string | Date | null
  expiresAt: string | Date | null
}

const statusVariant: Record<ApiKeyRowData["status"], "default" | "secondary" | "outline"> = {
  active: "default",
  expired: "outline",
  revoked: "secondary",
}

/** One API key, with a confirmation before it stops working. */
function ApiKeyRow({ apiKey, busy, canRevoke }: { apiKey: ApiKeyRowData; busy: boolean; canRevoke: boolean }) {
  const submit = useSubmit()
  return (
    <Row
      title={
        <>
          <span className="min-w-0 break-words">{apiKey.name}</span>
          <Badge variant={statusVariant[apiKey.status]}>{STATUS[apiKey.status]}</Badge>
        </>
      }
      actions={
        canRevoke && apiKey.status !== "revoked" ? (
          <AlertDialog>
            <AlertDialogTrigger
              render={
                <Button variant="ghost" className={`${ACTION} text-destructive`} disabled={busy}>
                  <Trash2 className="size-4" aria-hidden="true" />
                  Turn off
                </Button>
              }
            />
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Turn off “{apiKey.name}”?</AlertDialogTitle>
                <AlertDialogDescription>
                  It stops working right away, and so does the program that uses it. This can't be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => submit({ intent: "revoke-api-key", keyId: apiKey.id }, { method: "post" })}
                >
                  Turn off
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null
      }
    >
      <code className="font-mono text-xs">{apiKey.prefix}…</code>
      <span>{apiKey.lastUsedAt ? `Last used ${day(apiKey.lastUsedAt)}` : "Never used"}</span>
      <span>
        {apiKey.permissions.map((p) => APP_PERMISSION_LABELS[p as AppPermission] ?? p).join(", ") || "No permissions"}
      </span>
    </Row>
  )
}

const STATUS: Record<ApiKeyRowData["status"], string> = { active: "Works", expired: "Expired", revoked: "Turned off" }
