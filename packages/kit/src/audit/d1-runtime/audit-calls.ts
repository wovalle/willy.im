import type { SQLiteTable } from "drizzle-orm/sqlite-core"

import { getLogger } from "../../log.js"
import { logCall, type OnCall } from "../../method.js"
import type { CallEvent } from "../../types.js"
import type { DrizzleSQLiteDb } from "./with-audit.js"

const log = getLogger("kit.audit")

/** Inputs whose JSON is longer than this are stored as a truncated string. */
const DEFAULT_MAX_INPUT = 8_192

export type AuditCallsOptions = {
  /** The database to write to, from the call's context: `(ctx) => ctx.db`. */
  db: (ctx: any) => DrizzleSQLiteDb
  /** The events table: `d1AuditEventsTable({ contextColumns })`. */
  table: SQLiteTable
  /**
   * The context columns' values for a call, by column name:
   * `(ctx) => ({ workspace_id: ctx.tenantId })`. Empty values leave the column NULL.
   */
  context?: (ctx: any) => Record<string, string | null | undefined>
  /** Longest input JSON stored as is, in characters. Default 8192. */
  maxInput?: number
  /** The `onCall` this one runs first. Default kit's `logCall`, the `call` log line. */
  next?: OnCall
}

function subjectIdOf(output: unknown): string | null {
  if (!output || typeof output !== "object") return null
  const id = (output as { id?: unknown }).id
  if (typeof id === "string" || typeof id === "number") return String(id)
  return null
}

function inputOf(input: unknown, max: number): unknown {
  if (input === undefined) return null
  const json = JSON.stringify(input)
  if (json === undefined || json.length <= max) return input
  return `${json.slice(0, max)}…`
}

/**
 * An `onCall` that records every successful call that changed something in the
 * `audit_events` table: one row per call that entered the app (not `internal`)
 * and isn't hinted `readOnly`. The row:
 *
 *   name          "<service>.<method>"
 *   user_id       the principal: who it was done for
 *   actor_id      `principal.actor.id` when someone else really acted (an agent's key, an impersonator)
 *   subject       `<service>` / the output's `id`, when it has one
 *   data          `{ input, surface }`, the input truncated past `maxInput`
 *   context cols  from `context(ctx)`
 *
 * It runs `next` (the `call` log line, by default) first. A failed insert is
 * logged and never fails the call.
 *
 * @example
 * const auditEvents = d1AuditEventsTable({ contextColumns: [{ column: "workspace_id" }] })
 * createApp({
 *   // ...
 *   onCall: auditCalls({
 *     db: (ctx) => ctx.db,
 *     table: auditEvents,
 *     context: (ctx) => ({ workspace_id: ctx.tenantId }),
 *   }),
 * })
 */
export function auditCalls(options: AuditCallsOptions): OnCall {
  const next = options.next ?? logCall
  const max = options.maxInput ?? DEFAULT_MAX_INPUT

  return async (event: CallEvent<any>) => {
    await next(event)
    if (!event.ok || event.internal || event.hints.readOnly) return

    const name = `${event.service}.${event.method}`
    const principal = event.ctx?.caller?.principal as
      | { id: string; actor?: { id: string } }
      | null
      | undefined
    const actorId = principal?.actor?.id
    const subjectId = subjectIdOf(event.output)
    const context: Record<string, string> = {}
    for (const [column, value] of Object.entries(options.context?.(event.ctx) ?? {}))
      if (value) context[column] = value

    try {
      await (options.db(event.ctx) as any)
        .insert(options.table)
        .values({
          name,
          subject_type: subjectId ? event.service : null,
          subject_id: subjectId,
          user_id: principal?.id ?? null,
          actor_id: actorId && actorId !== principal?.id ? actorId : null,
          data: JSON.stringify({ input: inputOf(event.input, max), surface: event.surface }),
          ...context,
        })
        .run()
    } catch (error) {
      log.error("audit.call_failed", { call: name, error })
    }
  }
}
