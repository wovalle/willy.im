import { Link } from "react-router"
import { ChevronRight } from "lucide-react"

import type { Route } from "./+types/users"
import { consoleContext } from "~/lib/console.server"
import { day } from "~/lib/day"
import { Avatar } from "~/components/avatar"
import { Badge } from "~/components/ui/badge"
import { Rows } from "~/components/rows"
import { appContext } from "~/context"

export async function loader({ request, context: router }: Route.LoaderArgs) {
  const context = router.get(appContext)
  const ctx = await consoleContext(context, request, null, "*")
  const { users } = await ctx.services.users.list()
  const name = (u: (typeof users)[number]) => u.name || u.email
  return { users: users.sort((a, b) => name(a).localeCompare(name(b)) || a.email.localeCompare(b.email)) }
}

export default function AdminUsers({ loaderData }: Route.ComponentProps) {
  const { users } = loaderData
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold tracking-tight">People</h1>
      {users.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nobody yet.</p>
      ) : (
        <Rows>
          {users.map((u) => (
            <li key={u.id}>
              {/* Into their detail view, where a superadmin manages their linked identities. */}
              <Link
                to={`/users/${u.id}`}
                className="hover:bg-muted/50 focus-visible:ring-ring flex items-center gap-3 p-3 no-underline outline-none focus-visible:ring-3"
              >
                <Avatar userId={u.id} src={u.image} size={36} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{u.name || u.email}</span>
                  {u.name ? <span className="text-muted-foreground truncate text-sm">{u.email}</span> : null}
                </span>
                {u.emailVerified ? null : <Badge variant="outline">Email not confirmed</Badge>}
                <span className="text-muted-foreground hidden shrink-0 text-sm sm:block">Joined {day(u.createdAt)}</span>
                <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </Rows>
      )}
    </div>
  )
}
