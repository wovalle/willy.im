import {
  getTableColumns,
  getTableName,
  type InferInsertModel,
  type InferSelectModel,
  type SQL,
} from "drizzle-orm"
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core"

type JsonValue = Record<string, unknown>

export type AuditContext = {
  /**
   * Who it was done for: the principal (`principal.id`). Null when no user is
   * involved (a machine caller you name in a context column).
   */
  userId: string | null
  /**
   * Who really acted, when not `userId`: an agent's key acting for them, an
   * admin impersonating them (`principal.actor?.id`). Null or omitted otherwise.
   */
  actorId?: string | null
  /** Map of extra audit context column name → value (matching contextColumns). */
  context?: Record<string, string>
}

export type AuditLogInsertShape = {
  table_name: string
  operation: string
  row_id: string | null
  user_id: string | null
  actor_id: string | null
  old_data: string | null
  new_data: string | null
  [key: string]: unknown
}

/**
 * Minimal interface for a Drizzle SQLite database/transaction.
 * Works with D1, better-sqlite3, libsql.
 */
export type DrizzleSQLiteDb = {
  insert: (table: any) => any
  update: (table: any) => any
  delete: (table: any) => any
  select: (fields?: any) => any
}

function getPrimaryKeyColumn(table: SQLiteTable): SQLiteColumn | null {
  const cols = getTableColumns(table)
  const pk = Object.values(cols).find(
    (c) => (c as SQLiteColumn).primary,
  )
  return (pk as SQLiteColumn) ?? null
}

function getRowId(row: JsonValue, pk: SQLiteColumn | null): string | null {
  if (!pk) return null
  const val = row[pk.name]
  return val != null ? String(val) : null
}

/** An event `record` logs: what the wrapper can't see for itself. */
export type AuditEvent = {
  /** What was touched: a table, or any entity type ("user", "oauth_client"). */
  table: string
  /** `INSERT` / `UPDATE` / `DELETE`, or a verb of your own ("invite", "revoke"). */
  operation: string
  rowId?: string | null
  oldData?: JsonValue | null
  newData?: JsonValue | null
}

export type AuditedDb<TDb extends DrizzleSQLiteDb> = {
  /**
   * Log one event with this wrapper's context, without writing anything else:
   * a change made through another library (an auth framework, an external API)
   * or an action that changes no row.
   */
  record: (event: AuditEvent) => Promise<void>

  /**
   * Insert a row and log an INSERT audit event.
   * Returns the inserted row.
   */
  insert: <T extends SQLiteTable>(
    table: T,
    data: InferInsertModel<T>,
  ) => Promise<InferSelectModel<T>>

  /**
   * Update rows matching `where` and log an UPDATE audit event for each affected row.
   * Captures old_data (before) and new_data (after).
   * Returns the updated rows.
   */
  update: <T extends SQLiteTable>(
    table: T,
    where: SQL,
    data: Partial<InferInsertModel<T>>,
  ) => Promise<InferSelectModel<T>[]>

  /**
   * Delete rows matching `where` and log a DELETE audit event for each affected row.
   * Captures old_data.
   * Returns the deleted rows.
   */
  delete: <T extends SQLiteTable>(
    table: T,
    where: SQL,
  ) => Promise<InferSelectModel<T>[]>

  /** Access the underlying db for non-audited operations. */
  db: TDb
}

/**
 * Creates an audited wrapper around a Drizzle SQLite database.
 * Each insert/update/delete runs the data write and audit log insert sequentially
 * as individual statements (no transaction). This works with both D1 (async) and
 * better-sqlite3 (sync), but writes are best-effort: a failure between the data
 * write and the audit insert can leave one without the other.
 *
 * For atomic auditing on D1, use the trigger-based approach from `@willyim/kit/audit/d1`.
 *
 * @param db - A Drizzle SQLite database instance (D1, better-sqlite3, libsql)
 * @param auditTable - The Drizzle table definition for audit_logs
 * @param context - The audit context (userId, actorId, optional context columns)
 *
 * @example
 * import { withAudit } from "@willyim/kit/audit/d1-runtime"
 * import { d1AuditLogTable } from "@willyim/kit/audit/d1"
 *
 * const auditLogs = d1AuditLogTable()
 * const audited = withAudit(db, auditLogs, { userId: principal.id, actorId: principal.actor?.id })
 *
 * // Audited insert
 * await audited.insert(users, { id: "u1", name: "Ada" })
 *
 * // Audited update — captures old + new data
 * await audited.update(users, eq(users.id, "u1"), { name: "Ada Lovelace" })
 *
 * // Audited delete — captures deleted data
 * await audited.delete(users, eq(users.id, "u1"))
 *
 * // Non-audited access
 * audited.db.select().from(users).all()
 */
export function withAudit<TDb extends DrizzleSQLiteDb>(
  db: TDb,
  auditTable: SQLiteTable,
  context: AuditContext,
): AuditedDb<TDb> {
  const extraColumns = (() => {
    const cols = getTableColumns(auditTable)
    const known = new Set([
      "id",
      "table_name",
      "operation",
      "row_id",
      "user_id",
      "actor_id",
      "old_data",
      "new_data",
      "created_at",
    ])
    return Object.keys(cols).filter((k) => !known.has(k))
  })()

  const contextValues: Record<string, string> = { ...(context.context ?? {}) }

  function buildAuditRow(
    tableName: string,
    operation: string,
    rowId: string | null,
    oldData: JsonValue | null,
    newData: JsonValue | null,
  ): AuditLogInsertShape {
    const extra: Record<string, string> = {}
    for (const column of extraColumns) {
      const value = contextValues[column]
      if (value !== undefined && value !== "") {
        extra[column] = value
      }
    }

    return {
      table_name: tableName,
      operation,
      row_id: rowId,
      user_id: context.userId,
      actor_id: context.actorId ?? null,
      old_data: oldData ? JSON.stringify(oldData) : null,
      new_data: newData ? JSON.stringify(newData) : null,
      ...extra,
    }
  }

  return {
    db,

    async record(event) {
      await (db as any)
        .insert(auditTable)
        .values(
          buildAuditRow(
            event.table,
            event.operation,
            event.rowId ?? null,
            event.oldData ?? null,
            event.newData ?? null,
          ),
        )
        .run()
    },

    async insert(table, data) {
      const tableName = getTableName(table)
      const pk = getPrimaryKeyColumn(table)

      const [row] = await (db as any).insert(table).values(data).returning().all()
      const rowId = getRowId(row, pk)

      await (db as any)
        .insert(auditTable)
        .values(buildAuditRow(tableName, "INSERT", rowId, null, row))
        .run()

      return row
    },

    async update(table, where, data) {
      const tableName = getTableName(table)
      const pk = getPrimaryKeyColumn(table)

      const oldRows: JsonValue[] = await (db as any).select().from(table).where(where).all()
      const newRows: JsonValue[] = await (db as any).update(table).set(data).where(where).returning().all()

      for (let i = 0; i < newRows.length; i++) {
        const oldRow = oldRows[i] ?? null
        const newRow = newRows[i]!
        const rowId = getRowId(newRow, pk)

        await (db as any)
          .insert(auditTable)
          .values(buildAuditRow(tableName, "UPDATE", rowId, oldRow, newRow))
          .run()
      }

      return newRows as any
    },

    async delete(table, where) {
      const tableName = getTableName(table)
      const pk = getPrimaryKeyColumn(table)

      const oldRows: JsonValue[] = await (db as any).select().from(table).where(where).all()
      await (db as any).delete(table).where(where).run()

      for (const oldRow of oldRows) {
        const rowId = getRowId(oldRow, pk)
        await (db as any)
          .insert(auditTable)
          .values(buildAuditRow(tableName, "DELETE", rowId, oldRow, null))
          .run()
      }

      return oldRows as any
    },
  }
}
