import { Link } from "react-router"

import type { Route } from "./+types/users"
import { consoleContext } from "~/lib/console.server"
import { day } from "~/lib/day"
import { Avatar } from "~/components/avatar"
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
  return { users: (await ctx.services.users.list()).users }
}

export default function AdminUsers({ loaderData }: Route.ComponentProps) {
  const { users } = loaderData
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold tracking-tight">People</h1>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Email</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Email confirmed</TableHead>
            <TableHead>Joined</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-muted-foreground">
                Nobody yet.
              </TableCell>
            </TableRow>
          ) : (
            users.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  {/* The email is the row's handle into the user's detail view, where
                      a superadmin manages their linked identities. */}
                  <Link
                    to={`/users/${u.id}`}
                    className="flex items-center gap-2 font-medium underline decoration-foreground/30 underline-offset-4"
                  >
                    <Avatar userId={u.id} src={u.image} size={24} />
                    {u.email}
                  </Link>
                </TableCell>
                <TableCell>{u.name}</TableCell>
                <TableCell>
                  {u.emailVerified ? "Yes" : "No"}
                </TableCell>
                <TableCell className="text-muted-foreground text-xs">
                  {day(u.createdAt)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  )
}
