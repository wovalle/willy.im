import { Form, Link, useActionData, useNavigation, useSubmit } from "react-router"
import { Link2, Loader2, LogOut, Plus, Trash2 } from "lucide-react"

import type { Route } from "./+types/user-detail"
import { attempt, consoleContext, refused } from "~/lib/console.server"
import { day } from "~/lib/day"
import { Avatar } from "~/components/avatar"
import { CopyButton } from "~/components/copy-button"
import { Row, Rows } from "~/components/rows"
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
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"
import { appContext } from "~/context"

// The systems we know how to talk to. Free text would work — the service just
// lowercases whatever it's given — but a fixed set keeps the console honest
// about which providers actually resolve elsewhere in the IdP.
const PROVIDERS = ["slack", "whatsapp", "telegram"] as const
const PROVIDER_NAMES: Record<string, string> = {
  slack: "Slack",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  discord: "Discord",
}

export async function loader({ request, context: router, params }: Route.LoaderArgs) {
  const context = router.get(appContext)
  // Linking is superadmin-only in the service; gate the page the same way so a
  // non-admin never sees controls that would only 403.
  const ctx = await consoleContext(context, request, null, "*")
  const { user } = await ctx.services.users.find({ id: params.userId })
  if (!user) throw new Response("User not found", { status: 404 })
  const { identities } = await ctx.services.identities.list({ userId: params.userId })
  return { user, identities, discordLink: `${new URL(request.url).origin}/link/discord` }
}

export async function action({ request, context: router, params }: Route.ActionArgs) {
  const context = router.get(appContext)
  const ctx = await consoleContext(context, request, null, "*")
  const userId = params.userId
  const form = await request.formData()
  const intent = form.get("intent")

  if (intent === "link") {
    const provider = String(form.get("provider") ?? "").trim()
    const externalId = String(form.get("externalId") ?? "").trim()
    const label = String(form.get("label") ?? "").trim()
    if (!provider) return { error: "Choose where the account is.", field: "link" }
    if (!externalId) return { error: "Enter their ID there.", field: "link" }
    // The pair is unique: it belongs to nobody (link it), to this user already,
    // or to someone else (refused — silently re-pointing an identity hands one
    // person another's grants).
    const res = await attempt(
      () => ctx.services.identities.link({ userId, provider, externalId, label: label || undefined }),
      "link",
    )
    if (refused(res)) return res
    return { ok: res.created ? "linked" : "already-yours" }
  }

  if (intent === "sign_out_everywhere") {
    await ctx.services.users.sign_out_everywhere({ userId })
    return { ok: "signed-out" }
  }

  if (intent === "unlink") {
    await ctx.services.identities.unlink({ userId, id: String(form.get("id") ?? "") })
    return { ok: "unlinked" }
  }

  return { error: "Unknown action" }
}

export default function UserDetail({ loaderData }: Route.ComponentProps) {
  const { user, identities, discordLink } = loaderData
  const actionData = useActionData<typeof action>()
  const nav = useNavigation()
  const busy = nav.state !== "idle"

  const error = actionData && "error" in actionData ? actionData.error : null
  const field = actionData && "field" in actionData ? actionData.field : null

  return (
    <div className="flex flex-col gap-6">
      {/* Breadcrumb-as-title: the back link is the trail, the leaf is the h1. */}
      <div className="flex flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar userId={user.id} src={user.image} size={32} />
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-baseline gap-1.5">
            <Link
              to="/users"
              className="text-muted-foreground hover:text-foreground text-xl font-semibold tracking-tight no-underline transition-colors"
            >
              People
            </Link>
            <span aria-hidden="true" className="text-muted-foreground text-xl font-semibold">
              /
            </span>
            <h1 className="min-w-0 text-xl font-semibold tracking-tight break-words">{user.name || user.email}</h1>
          </nav>
        </div>
        {user.name ? <p className="text-muted-foreground text-sm break-words">{user.email}</p> : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Link2 className="text-muted-foreground size-4" />
            Their other accounts
          </CardTitle>
          <CardDescription>
            When they write to an app from Slack, WhatsApp, Telegram or Discord, this is how it knows it's them.
            Discord they connect themselves, with this link.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div>
            <CopyButton value={discordLink} label="Copy the Discord link" show />
          </div>
          {identities.length === 0 ? (
            <p className="text-muted-foreground text-sm">No other accounts yet.</p>
          ) : (
            <Rows>
              {identities.map((i) => (
                <IdentityRow key={i.id} identity={i} busy={busy} />
              ))}
            </Rows>
          )}
          <LinkIdentityForm key={identities.length} busy={busy} error={field === "link" ? (error ?? null) : null} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sign them out</CardTitle>
          <CardDescription>Of Guachi and every app, on all their devices. They can sign in again.</CardDescription>
        </CardHeader>
        <CardContent>
          <Form method="post" className="flex flex-col">
            <input type="hidden" name="intent" value="sign_out_everywhere" />
            <Button type="submit" variant="outline" disabled={busy} className="h-11 sm:h-9 sm:self-start">
              <LogOut className="size-4" />
              Sign them out everywhere
            </Button>
          </Form>
        </CardContent>
      </Card>
    </div>
  )
}

/** Pin an external id to this user: provider + external id + optional label. */
function LinkIdentityForm({ busy, error }: { busy: boolean; error: string | null }) {
  return (
    <Form method="post" aria-labelledby="add-account" className="flex flex-col gap-3 border-t pt-4">
      <input type="hidden" name="intent" value="link" />
      <h3 id="add-account" className="font-medium">
        Add another account
      </h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="provider">Where</Label>
          <select
            id="provider"
            name="provider"
            disabled={busy}
            className="border-input focus-visible:ring-ring/50 h-11 w-full rounded-lg border bg-transparent px-2.5 text-base focus-visible:ring-[3px] focus-visible:outline-none sm:h-9 sm:text-sm"
          >
            {PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_NAMES[p]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="externalId">Their ID there</Label>
          <Input
            id="externalId"
            name="externalId"
            placeholder="U01ABC23DEF"
            autoCapitalize="none"
            required
            aria-invalid={!!error}
            disabled={busy}
            className="h-11 font-mono sm:h-9"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="label">Note (optional)</Label>
          <Input id="label" name="label" placeholder="work Slack" disabled={busy} className="h-11 sm:h-9" />
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy} className="h-11 text-base sm:h-9 sm:self-start sm:text-sm">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Add account
      </Button>
    </Form>
  )
}

type IdentityRowData = {
  id: string
  provider: string
  externalId: string
  label: string | null
  createdAt: string | Date
}

/** A single linked identity with an inline unlink confirmation. */
function IdentityRow({ identity, busy }: { identity: IdentityRowData; busy: boolean }) {
  const submit = useSubmit()
  const provider = PROVIDER_NAMES[identity.provider] ?? identity.provider
  return (
    <Row
      title={
        <>
          {provider}
          {identity.label ? <Badge variant="secondary">{identity.label}</Badge> : null}
        </>
      }
      actions={
        <AlertDialog>
          <AlertDialogTrigger
            render={
              <Button variant="ghost" className="text-destructive h-11 sm:h-8" disabled={busy}>
                <Trash2 className="size-3.5" />
                Remove
              </Button>
            }
          />
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Remove {provider} {identity.externalId}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Apps they write to from {provider} will stop knowing it's them. You can add it again later.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => submit({ intent: "unlink", id: identity.id }, { method: "post" })}
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      }
    >
      <code className="font-mono text-xs break-all">{identity.externalId}</code>
      <span>Since {day(identity.createdAt)}</span>
    </Row>
  )
}
