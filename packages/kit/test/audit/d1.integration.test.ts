import assert from "node:assert/strict"
import { test } from "vitest"

import Database from "better-sqlite3"
import { asc, eq, sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/better-sqlite3"
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core"

import {
  createAttachD1AuditTriggerSql,
  createAttachD1AuditTriggerSqlWithColumns,
  createAttachD1AuditTriggersSql,
  createAttachD1AuditTriggersSqlWithColumns,
  createD1AuditInstallSql,
  d1AuditLogTable,
  d1AuditContextTable,
  withD1AuditedTransaction,
} from "../../src/audit/d1/index.js"

const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
})

const invoices = sqliteTable("invoices", {
  invoice_id: text("invoice_id").primaryKey(),
  amount: integer("amount").notNull(),
})

const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  last_seen_at: text("last_seen_at"),
  hits: integer("hits").notNull().default(0),
})

const auditLogs = d1AuditLogTable()

function setupSessions(triggerSql: string) {
  const sqlite = new Database(":memory:")
  const db = drizzle({ client: sqlite })
  sqlite.exec(createD1AuditInstallSql())
  sqlite.exec(`
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      last_seen_at TEXT,
      hits INTEGER NOT NULL DEFAULT 0
    );
  `)
  sqlite.exec(triggerSql)
  return { db, sqlite }
}

function heartbeatThenRename(db: ReturnType<typeof drizzle>) {
  db.insert(sessions).values({ id: "s1", name: "Ada" }).run()
  // Heartbeat: only bookkeeping columns change.
  db.update(sessions).set({ last_seen_at: "t1", hits: 1 }).where(eq(sessions.id, "s1")).run()
  // Real change alongside a bookkeeping one.
  db.update(sessions).set({ name: "Ada Lovelace", last_seen_at: "t2" }).where(eq(sessions.id, "s1")).run()
  db.delete(sessions).where(eq(sessions.id, "s1")).run()
  return db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
}
const auditContext = d1AuditContextTable()

function setupDb() {
  const sqlite = new Database(":memory:")
  const db = drizzle({ client: sqlite })

  sqlite.exec(createD1AuditInstallSql())
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE invoices (
      invoice_id TEXT PRIMARY KEY,
      amount INTEGER NOT NULL
    );
  `)
  sqlite.exec(
    createAttachD1AuditTriggersSql([
      { table: "users" },
      { table: "invoices", rowIdColumn: "invoice_id" },
    ]),
  )

  return { db, sqlite }
}

test("d1 auditing works end to end (without row data)", () => {
  const { db, sqlite } = setupDb()

  try {
    // Insert without audit context: user_id = NULL
    db.insert(users).values({ id: "user_0", name: "No Context" }).run()

    const noContextLogs = db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
    assert.equal(noContextLogs.length, 1)
    assert.equal(noContextLogs[0]?.user_id, null)
    assert.equal(noContextLogs[0]?.table_name, "users")
    assert.equal(noContextLogs[0]?.operation, "INSERT")
    assert.equal(noContextLogs[0]?.row_id, "user_0")

    // With audit context
    withD1AuditedTransaction(db, "user_123", (tx) => {
      tx.insert(users).values({ id: "user_1", name: "Ada" }).run()
      tx.update(users).set({ name: "Ada Lovelace" }).where(eq(users.id, "user_1")).run()
      tx.insert(invoices).values({ invoice_id: "inv_1", amount: 42 }).run()
      tx.delete(users).where(eq(users.id, "user_1")).run()
    })

    const logs = db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
    assert.equal(logs.length, 5)

    // INSERT user
    assert.equal(logs[1]?.table_name, "users")
    assert.equal(logs[1]?.operation, "INSERT")
    assert.equal(logs[1]?.row_id, "user_1")
    assert.equal(logs[1]?.user_id, "user_123")

    // UPDATE user
    assert.equal(logs[2]?.table_name, "users")
    assert.equal(logs[2]?.operation, "UPDATE")
    assert.equal(logs[2]?.row_id, "user_1")
    assert.equal(logs[2]?.user_id, "user_123")

    // INSERT invoice (custom rowIdColumn)
    assert.equal(logs[3]?.table_name, "invoices")
    assert.equal(logs[3]?.operation, "INSERT")
    assert.equal(logs[3]?.row_id, "inv_1")

    // DELETE user
    assert.equal(logs[4]?.table_name, "users")
    assert.equal(logs[4]?.operation, "DELETE")
    assert.equal(logs[4]?.row_id, "user_1")
    assert.equal(logs[4]?.user_id, "user_123")

    // Context table should be clean after transaction
    const contextRows = db.select().from(auditContext).all()
    assert.equal(contextRows.length, 0)
  } finally {
    sqlite.close()
  }
})

test("d1 column-aware triggers capture full row data", () => {
  const sqlite = new Database(":memory:")
  const db = drizzle({ client: sqlite })

  try {
    sqlite.exec(createD1AuditInstallSql())
    sqlite.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );
    `)
    sqlite.exec(
      createAttachD1AuditTriggersSqlWithColumns([
        { table: "users", columns: ["id", "name"] },
      ]),
    )

    withD1AuditedTransaction(db, "user_1", (tx) => {
      tx.insert(users).values({ id: "u1", name: "Ada" }).run()
      tx.update(users).set({ name: "Ada Lovelace" }).where(eq(users.id, "u1")).run()
      tx.delete(users).where(eq(users.id, "u1")).run()
    })

    const logs = db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
    assert.equal(logs.length, 3)

    // INSERT: new_data captured
    assert.equal(logs[0]?.operation, "INSERT")
    assert.deepEqual(JSON.parse(logs[0]?.new_data as string), { id: "u1", name: "Ada" })
    assert.equal(logs[0]?.old_data, null)

    // UPDATE: old_data and new_data captured
    assert.equal(logs[1]?.operation, "UPDATE")
    assert.deepEqual(JSON.parse(logs[1]?.old_data as string), { id: "u1", name: "Ada" })
    assert.deepEqual(JSON.parse(logs[1]?.new_data as string), { id: "u1", name: "Ada Lovelace" })

    // DELETE: old_data captured
    assert.equal(logs[2]?.operation, "DELETE")
    assert.deepEqual(JSON.parse(logs[2]?.old_data as string), { id: "u1", name: "Ada Lovelace" })
    assert.equal(logs[2]?.new_data, null)
  } finally {
    sqlite.close()
  }
})

test("d1 workspace_id column and context are stored when enabled", () => {
  const sqlite = new Database(":memory:")
  const auditLogsWithWorkspace = d1AuditLogTable({
    contextColumns: [{ column: "workspace_id" }],
  })
  const db = drizzle({ client: sqlite })

  try {
    sqlite.exec(createD1AuditInstallSql({ contextColumns: [{ column: "workspace_id" }] }))
    sqlite.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );
    `)
    sqlite.exec(
      createAttachD1AuditTriggersSql(
        [{ table: "users" }],
        { contextColumns: [{ column: "workspace_id" }] },
      ),
    )

    withD1AuditedTransaction(
      db,
      "user_1",
      (tx) => {
        tx.insert(users).values({ id: "u1", name: "Alice" }).run()
      },
      { context: { workspace_id: "ws_1" } },
    )

    const logs = db.select().from(auditLogsWithWorkspace).all()
    assert.equal(logs.length, 1)
    assert.equal(logs[0]?.user_id, "user_1")
    assert.equal((logs[0] as Record<string, unknown>).workspace_id, "ws_1")

    // Without workspace
    withD1AuditedTransaction(db, "user_2", (tx) => {
      tx.insert(users).values({ id: "u2", name: "Bob" }).run()
    })

    const logs2 = db
      .select()
      .from(auditLogsWithWorkspace)
      .orderBy(asc(auditLogsWithWorkspace.id))
      .all()
    assert.equal(logs2.length, 2)
    assert.equal(logs2[1]?.user_id, "user_2")
    assert.equal((logs2[1] as Record<string, unknown>).workspace_id, null)
  } finally {
    sqlite.close()
  }
})

test("d1 generic contextColumns populate and stay NULL without context", () => {
  const sqlite = new Database(":memory:")
  const contextColumns = [
    { column: "workspace_id" },
    { column: "tenant_id" },
    { column: "request_id" },
  ]
  const auditLogsWithCtx = d1AuditLogTable({ contextColumns })
  const db = drizzle({ client: sqlite })

  try {
    sqlite.exec(createD1AuditInstallSql({ contextColumns }))
    sqlite.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );
    `)
    sqlite.exec(
      createAttachD1AuditTriggersSql([{ table: "users" }], { contextColumns }),
    )

    withD1AuditedTransaction(
      db,
      "user_1",
      (tx) => {
        tx.insert(users).values({ id: "u1", name: "Alice" }).run()
        tx.update(users).set({ name: "Alice Updated" }).where(eq(users.id, "u1")).run()
        tx.delete(users).where(eq(users.id, "u1")).run()
      },
      {
        context: {
          workspace_id: "ws_1",
          tenant_id: "tenant_1",
          request_id: "req_1",
        },
      },
    )

    const logs = db
      .select()
      .from(auditLogsWithCtx)
      .orderBy(asc(auditLogsWithCtx.id))
      .all()
    assert.equal(logs.length, 3)
    for (const log of logs) {
      const row = log as Record<string, unknown>
      assert.equal(row.user_id, "user_1")
      assert.equal(row.workspace_id, "ws_1")
      assert.equal(row.tenant_id, "tenant_1")
      assert.equal(row.request_id, "req_1")
    }
    assert.equal(logs[0]?.operation, "INSERT")
    assert.equal(logs[1]?.operation, "UPDATE")
    assert.equal(logs[2]?.operation, "DELETE")

    // No context: all context columns NULL.
    db.insert(users).values({ id: "u2", name: "No Context" }).run()
    const all = db
      .select()
      .from(auditLogsWithCtx)
      .orderBy(asc(auditLogsWithCtx.id))
      .all()
    const last = all[all.length - 1] as Record<string, unknown>
    assert.equal(last.user_id, null)
    assert.equal(last.workspace_id, null)
    assert.equal(last.tenant_id, null)
    assert.equal(last.request_id, null)
  } finally {
    sqlite.close()
  }
})

test("d1 writes without audit context produce rows with user_id = NULL", () => {
  const { db, sqlite } = setupDb()

  try {
    db.insert(users).values({ id: "u1", name: "Alice" }).run()
    db.update(users).set({ name: "Alice Updated" }).where(eq(users.id, "u1")).run()
    db.delete(users).where(eq(users.id, "u1")).run()

    const logs = db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
    assert.equal(logs.length, 3)

    assert.equal(logs[0]?.operation, "INSERT")
    assert.equal(logs[0]?.user_id, null)
    assert.equal(logs[0]?.row_id, "u1")

    assert.equal(logs[1]?.operation, "UPDATE")
    assert.equal(logs[1]?.user_id, null)

    assert.equal(logs[2]?.operation, "DELETE")
    assert.equal(logs[2]?.user_id, null)
  } finally {
    sqlite.close()
  }
})

test("d1 trigger SQL handles table names with special characters", () => {
  const sqlite = new Database(":memory:")
  const db = drizzle({ client: sqlite })

  try {
    sqlite.exec(createD1AuditInstallSql())
    // Table name with a single quote — the quoteLiteral fix prevents SQL breakage
    const tableName = "user's_data"
    sqlite.exec(`CREATE TABLE "${tableName}" (id TEXT PRIMARY KEY, val TEXT);`)
    sqlite.exec(
      createAttachD1AuditTriggersSql([{ table: tableName }]),
    )

    // Seed context and insert
    withD1AuditedTransaction(db, "tester", (tx) => {
      tx.run(sql`INSERT INTO "${sql.raw(tableName)}" (id, val) VALUES ('r1', 'hello')`)
    })

    const logs = db.select().from(auditLogs).all()
    assert.equal(logs.length, 1)
    assert.equal(logs[0]?.table_name, tableName)
    assert.equal(logs[0]?.row_id, "r1")
    assert.equal(logs[0]?.user_id, "tester")
  } finally {
    sqlite.close()
  }
})

test("d1 column-aware triggers handle column names with special characters", () => {
  const sqlite = new Database(":memory:")
  const db = drizzle({ client: sqlite })

  try {
    sqlite.exec(createD1AuditInstallSql())
    sqlite.exec(`CREATE TABLE items (id TEXT PRIMARY KEY, "user's name" TEXT);`)
    sqlite.exec(
      createAttachD1AuditTriggersSqlWithColumns([
        { table: "items", columns: ["id", "user's name"] },
      ]),
    )

    withD1AuditedTransaction(db, "tester", (tx) => {
      tx.run(sql`INSERT INTO items (id, "user's name") VALUES ('i1', 'Ada')`)
    })

    const logs = db.select().from(auditLogs).all()
    assert.equal(logs.length, 1)
    const newData = JSON.parse(logs[0]?.new_data as string)
    assert.equal(newData["user's name"], "Ada")
  } finally {
    sqlite.close()
  }
})

test("d1 onlyColumns logs only UPDATEs that change a listed column", () => {
  const { db, sqlite } = setupSessions(
    createAttachD1AuditTriggerSql({ table: "sessions", onlyColumns: ["name"] }),
  )

  try {
    const logs = heartbeatThenRename(db)
    assert.deepEqual(
      logs.map((l) => l.operation),
      ["INSERT", "UPDATE", "DELETE"],
    )
  } finally {
    sqlite.close()
  }
})

test("d1 onlyColumns treats NULL to value as a change", () => {
  const { db, sqlite } = setupSessions(
    createAttachD1AuditTriggerSql({ table: "sessions", onlyColumns: ["last_seen_at"] }),
  )

  try {
    db.insert(sessions).values({ id: "s1", name: "Ada" }).run()
    db.update(sessions).set({ hits: 1 }).where(eq(sessions.id, "s1")).run()
    db.update(sessions).set({ last_seen_at: "t1" }).where(eq(sessions.id, "s1")).run()

    const logs = db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
    assert.deepEqual(
      logs.map((l) => l.operation),
      ["INSERT", "UPDATE"],
    )
  } finally {
    sqlite.close()
  }
})

test("d1 ignoreColumns skips heartbeat UPDATEs and keeps ignored columns in snapshots", () => {
  const { db, sqlite } = setupSessions(
    createAttachD1AuditTriggerSqlWithColumns({
      table: "sessions",
      columns: ["id", "name", "last_seen_at", "hits"],
      ignoreColumns: ["last_seen_at", "hits"],
    }),
  )

  try {
    const logs = heartbeatThenRename(db)
    assert.deepEqual(
      logs.map((l) => l.operation),
      ["INSERT", "UPDATE", "DELETE"],
    )
    assert.deepEqual(JSON.parse(logs[1]?.old_data as string), {
      id: "s1",
      name: "Ada",
      last_seen_at: "t1",
      hits: 1,
    })
    assert.deepEqual(JSON.parse(logs[1]?.new_data as string), {
      id: "s1",
      name: "Ada Lovelace",
      last_seen_at: "t2",
      hits: 1,
    })
  } finally {
    sqlite.close()
  }
})

test("d1 ignoreColumns / onlyColumns validation", () => {
  assert.throws(
    () => createAttachD1AuditTriggerSql({ table: "sessions", ignoreColumns: ["hits"] }),
    /createAttachD1AuditTriggerSqlWithColumns/,
  )
  assert.throws(
    () =>
      createAttachD1AuditTriggerSql({ table: "sessions", ignoreColumns: ["hits"], onlyColumns: ["name"] }),
    /mutually exclusive/,
  )
  assert.throws(
    () => createAttachD1AuditTriggerSql({ table: "sessions", onlyColumns: [] }),
    /onlyColumns must contain at least one column/,
  )
  assert.throws(
    () =>
      createAttachD1AuditTriggerSqlWithColumns({
        table: "sessions",
        columns: ["id", "name"],
        ignoreColumns: ["hits"],
      }),
    /not in columns: hits/,
  )
  assert.throws(
    () =>
      createAttachD1AuditTriggerSqlWithColumns({
        table: "sessions",
        columns: ["id", "name"],
        ignoreColumns: ["id", " name "],
      }),
    /at least one column to watch/,
  )
})

test("d1 triggers read actor_id from the audit context next to user_id", () => {
  const sqlite = new Database(":memory:")
  const db = drizzle({ client: sqlite })
  try {
    sqlite.exec(createD1AuditInstallSql())
    sqlite.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL);`)
    sqlite.exec(createAttachD1AuditTriggersSql([{ table: "users" }]))

    withD1AuditedTransaction(
      db,
      "user:grace",
      (tx) => {
        tx.insert(users).values({ id: "u1", name: "Alice" }).run()
      },
      { context: { actor_id: "apikey:butler" } },
    )
    withD1AuditedTransaction(db, "user:grace", (tx) => {
      tx.insert(users).values({ id: "u2", name: "Bob" }).run()
    })

    const logs = db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
    assert.deepEqual(
      logs.map((l) => [l.user_id, l.actor_id]),
      [
        ["user:grace", "apikey:butler"],
        ["user:grace", null],
      ],
    )
  } finally {
    sqlite.close()
  }
})
