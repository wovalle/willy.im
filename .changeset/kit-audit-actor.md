---
"@willyim/kit": minor
---

The audit records who acted for whom. Every audit table (`audit_logs`, `audit_events`; D1 and Postgres) has a nullable `actor_id` next to `user_id`: `user_id` is who it was done for (`principal.id`), `actor_id` who really acted when that's someone else (`principal.actor?.id`: an impersonator, an agent's delegating key). `withAudit` / `withAuditEvents` take `actorId`; the triggers read it from context (`actor_id` in `_audit_context`, the `app.actor_id` GUC); `AuditEventRow` has `actorId` and the event filters take it. **Existing audit tables need the new column**: `ALTER TABLE audit_logs ADD COLUMN actor_id TEXT` (and on `audit_events`), or let drizzle-kit generate it from the table helper; Postgres installs can run `createAuditAddContextColumnsSql()`; re-attach triggers to write it.

`auditCalls({ db, table, context })` in `@willyim/kit/audit/d1-runtime`: an `onCall` that records one `audit_events` row per successful, non-`readOnly` call from outside the app (name `<service>.<method>`, `user_id`, `actor_id`, the output's `id` as subject, `{ input, surface }` as data, the context columns), after the `call` log line; a failed insert is logged, never thrown. `CallEvent` carries the method's `hints` and, on success, its `output`. `logCall`, kit's default `onCall`, is exported to compose with.
