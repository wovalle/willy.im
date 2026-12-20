import assert from "node:assert/strict"
import { test } from "vitest"

import Database from "better-sqlite3"
import { SQL, asc, eq, is, isNull } from "drizzle-orm"
import { drizzle } from "drizzle-orm/better-sqlite3"
import { getTableConfig, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"

import { d1AuditLogTable } from "../../src/audit/d1/index.js"
import { withAudit } from "../../src/audit/d1-runtime/index.js"

const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email"),
})

const invoices = sqliteTable("invoices", {
  invoice_id: text("invoice_id").primaryKey(),
  amount: integer("amount").notNull(),
  status: text("status").notNull().default("pending"),
})

const auditLogs = d1AuditLogTable()

function setupDb() {
  const sqlite = new Database(":memory:")
  const db = drizzle({ client: sqlite })

  sqlite.exec(`
    CREATE TABLE audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL,
      operation TEXT NOT NULL,
      row_id TEXT,
      user_id TEXT,
      actor_id TEXT,
      old_data TEXT,
      new_data TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT
    );
    CREATE TABLE invoices (
      invoice_id TEXT PRIMARY KEY,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
    );
  `)

  return { db, sqlite }
}

test("withAudit insert logs audit row with new_data", async () => {
  const { db, sqlite } = setupDb()
  try {
    const audited = withAudit(db, auditLogs, { userId: "user_1" })

    const row = await audited.insert(users, { id: "u1", name: "Ada", email: "ada@example.com" })
    assert.equal(row.id, "u1")
    assert.equal(row.name, "Ada")

    const logs = db.select().from(auditLogs).all()
    assert.equal(logs.length, 1)
    assert.equal(logs[0]?.table_name, "users")
    assert.equal(logs[0]?.operation, "INSERT")
    assert.equal(logs[0]?.row_id, "u1")
    assert.equal(logs[0]?.user_id, "user_1")
    assert.equal(logs[0]?.old_data, null)
    assert.deepEqual(JSON.parse(logs[0]?.new_data as string), {
      id: "u1",
      name: "Ada",
      email: "ada@example.com",
    })
  } finally {
    sqlite.close()
  }
})

test("withAudit update captures old and new data", async () => {
  const { db, sqlite } = setupDb()
  try {
    db.insert(users).values({ id: "u1", name: "Ada", email: "ada@example.com" }).run()

    const audited = withAudit(db, auditLogs, { userId: "user_2" })
    const rows = await audited.update(users, eq(users.id, "u1"), { name: "Ada Lovelace" })

    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.name, "Ada Lovelace")

    const logs = db.select().from(auditLogs).all()
    assert.equal(logs.length, 1)
    assert.equal(logs[0]?.operation, "UPDATE")
    assert.equal(logs[0]?.row_id, "u1")
    assert.equal(logs[0]?.user_id, "user_2")

    const oldData = JSON.parse(logs[0]?.old_data as string)
    assert.equal(oldData.name, "Ada")
    assert.equal(oldData.email, "ada@example.com")

    const newData = JSON.parse(logs[0]?.new_data as string)
    assert.equal(newData.name, "Ada Lovelace")
    assert.equal(newData.email, "ada@example.com")
  } finally {
    sqlite.close()
  }
})

test("withAudit delete captures old data", async () => {
  const { db, sqlite } = setupDb()
  try {
    db.insert(users).values({ id: "u1", name: "Ada" }).run()

    const audited = withAudit(db, auditLogs, { userId: "user_3" })
    const deleted = await audited.delete(users, eq(users.id, "u1"))

    assert.equal(deleted.length, 1)
    assert.equal(deleted[0]?.id, "u1")

    const remaining = db.select().from(users).all()
    assert.equal(remaining.length, 0)

    const logs = db.select().from(auditLogs).all()
    assert.equal(logs.length, 1)
    assert.equal(logs[0]?.operation, "DELETE")
    assert.equal(logs[0]?.row_id, "u1")
    assert.equal(logs[0]?.user_id, "user_3")
    assert.deepEqual(JSON.parse(logs[0]?.old_data as string), {
      id: "u1",
      name: "Ada",
      email: null,
    })
    assert.equal(logs[0]?.new_data, null)
  } finally {
    sqlite.close()
  }
})

test("withAudit works with custom primary key column", async () => {
  const { db, sqlite } = setupDb()
  try {
    const audited = withAudit(db, auditLogs, { userId: "user_1" })

    await audited.insert(invoices, { invoice_id: "inv_1", amount: 100 })
    await audited.update(invoices, eq(invoices.invoice_id, "inv_1"), { amount: 200 })
    await audited.delete(invoices, eq(invoices.invoice_id, "inv_1"))

    const logs = db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
    assert.equal(logs.length, 3)

    assert.equal(logs[0]?.table_name, "invoices")
    assert.equal(logs[0]?.row_id, "inv_1")

    assert.equal(logs[1]?.operation, "UPDATE")
    assert.equal(logs[1]?.row_id, "inv_1")
    assert.equal(JSON.parse(logs[1]?.old_data as string).amount, 100)
    assert.equal(JSON.parse(logs[1]?.new_data as string).amount, 200)

    assert.equal(logs[2]?.operation, "DELETE")
    assert.equal(logs[2]?.row_id, "inv_1")
  } finally {
    sqlite.close()
  }
})

test("withAudit handles multi-row update", async () => {
  const { db, sqlite } = setupDb()
  try {
    db.insert(users).values([
      { id: "u1", name: "Ada" },
      { id: "u2", name: "Bob" },
      { id: "u3", name: "Carol" },
    ]).run()

    const audited = withAudit(db, auditLogs, { userId: "admin" })
    const rows = await audited.update(users, isNull(users.email), { email: "bulk@example.com" })

    assert.equal(rows.length, 3)

    const logs = db.select().from(auditLogs).orderBy(asc(auditLogs.id)).all()
    assert.equal(logs.length, 3)

    for (const log of logs) {
      assert.equal(log.operation, "UPDATE")
      assert.equal(log.user_id, "admin")
      assert.equal(JSON.parse(log.new_data as string).email, "bulk@example.com")
    }
  } finally {
    sqlite.close()
  }
})

test("withAudit with workspace_id", async () => {
  const sqlite = new Database(":memory:")
  const auditLogsWithWs = d1AuditLogTable({
    contextColumns: [{ column: "workspace_id" }],
  })
  const db = drizzle({ client: sqlite })

  try {
    sqlite.exec(`
      CREATE TABLE audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_name TEXT NOT NULL,
        operation TEXT NOT NULL,
        row_id TEXT,
        user_id TEXT,
      actor_id TEXT,
        workspace_id TEXT,
        old_data TEXT,
        new_data TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT
      );
    `)

    const audited = withAudit(db, auditLogsWithWs, {
      userId: "user_1",
      context: { workspace_id: "ws_1" },
    })
    await audited.insert(users, { id: "u1", name: "Ada" })

    const logs = db.select().from(auditLogsWithWs).all()
    assert.equal(logs.length, 1)
    assert.equal(logs[0]?.user_id, "user_1")
    assert.equal((logs[0] as Record<string, unknown>).workspace_id, "ws_1")
  } finally {
    sqlite.close()
  }
})

test("withAudit with generic context columns", async () => {
  const sqlite = new Database(":memory:")
  const auditLogsWithCtx = d1AuditLogTable({
    contextColumns: [
      { column: "workspace_id" },
      { column: "tenant_id" },
      { column: "request_id" },
    ],
  })
  const db = drizzle({ client: sqlite })

  try {
    sqlite.exec(`
      CREATE TABLE audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_name TEXT NOT NULL,
        operation TEXT NOT NULL,
        row_id TEXT,
        user_id TEXT,
      actor_id TEXT,
        workspace_id TEXT,
        tenant_id TEXT,
        request_id TEXT,
        old_data TEXT,
        new_data TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT
      );
    `)

    const audited = withAudit(db, auditLogsWithCtx, {
      userId: "user_1",
      context: {
        workspace_id: "ws_1",
        tenant_id: "tenant_1",
        request_id: "req_1",
      },
    })
    await audited.insert(users, { id: "u1", name: "Ada" })

    const logs = db.select().from(auditLogsWithCtx).all()
    assert.equal(logs.length, 1)
    const row = logs[0] as Record<string, unknown>
    assert.equal(row.user_id, "user_1")
    assert.equal(row.workspace_id, "ws_1")
    assert.equal(row.tenant_id, "tenant_1")
    assert.equal(row.request_id, "req_1")

    // No context: extra columns stay NULL.
    const auditedNoCtx = withAudit(db, auditLogsWithCtx, { userId: "user_2" })
    await auditedNoCtx.insert(users, { id: "u2", name: "Bob" })

    const all = db.select().from(auditLogsWithCtx).orderBy(asc(auditLogsWithCtx.id)).all()
    const last = all[all.length - 1] as Record<string, unknown>
    assert.equal(last.user_id, "user_2")
    assert.equal(last.workspace_id, null)
    assert.equal(last.tenant_id, null)
    assert.equal(last.request_id, null)
  } finally {
    sqlite.close()
  }
})

test("withAudit.db gives access to raw db for non-audited ops", async () => {
  const { db, sqlite } = setupDb()
  try {
    const audited = withAudit(db, auditLogs, { userId: "user_1" })

    audited.db.insert(users).values({ id: "u1", name: "Ada" }).run()

    const logs = db.select().from(auditLogs).all()
    assert.equal(logs.length, 0)

    const rows = db.select().from(users).all()
    assert.equal(rows.length, 1)
  } finally {
    sqlite.close()
  }
})

test("withAudit.record logs an event the wrapper didn't make, with the bound context", async () => {
  const sqlite = new Database(":memory:")
  const auditLogsWithCtx = d1AuditLogTable({
    contextColumns: [{ column: "application_id" }, { column: "actor" }],
  })
  const db = drizzle({ client: sqlite })
  try {
    sqlite.exec(`
      CREATE TABLE audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_name TEXT NOT NULL,
        operation TEXT NOT NULL,
        row_id TEXT,
        user_id TEXT,
      actor_id TEXT,
        application_id TEXT,
        actor TEXT,
        old_data TEXT,
        new_data TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)

    await withAudit(db, auditLogsWithCtx, {
      userId: "u1",
      context: { application_id: "notes", actor: "user:u1" },
    }).record({ table: "member", operation: "invite", newData: { email: "a@b.c" } })
    // A machine caller: no user, named in a context column.
    await withAudit(db, auditLogsWithCtx, {
      userId: null,
      context: { application_id: "notes", actor: "apikey:k1" },
    }).record({ table: "api_key", operation: "revoke", rowId: "k1" })

    const [invite, revoke] = db
      .select()
      .from(auditLogsWithCtx)
      .orderBy(asc(auditLogsWithCtx.id))
      .all() as Record<string, unknown>[]
    assert.equal(invite!.operation, "invite")
    assert.equal(invite!.user_id, "u1")
    assert.equal(invite!.actor, "user:u1")
    assert.equal(invite!.application_id, "notes")
    assert.deepEqual(JSON.parse(invite!.new_data as string), { email: "a@b.c" })
    assert.equal(invite!.old_data, null)
    assert.equal(revoke!.user_id, null)
    assert.equal(revoke!.actor, "apikey:k1")
    assert.equal(revoke!.row_id, "k1")
  } finally {
    sqlite.close()
  }
})

test("d1AuditLogTable declares created_at's default as SQL, as the install SQL does", () => {
  const created = getTableConfig(d1AuditLogTable()).columns.find((c) => c.name === "created_at")
  assert.ok(is(created!.default, SQL))
})

test("d1AuditLogTable indexes each context column unless told not to", () => {
  const { indexes } = getTableConfig(
    d1AuditLogTable({
      contextColumns: [{ column: "workspace_id" }, { column: "actor", index: false }],
    }),
  )
  const names = indexes.map((i) => i.config.name)
  assert.ok(names.includes("audit_logs_workspace_id_idx"))
  assert.ok(!names.includes("audit_logs_actor_idx"))
})

test("d1AuditLogTable types its context columns by name", () => {
  const table = d1AuditLogTable({ contextColumns: [{ column: "application_id" }] })
  assert.equal(table.application_id.name, "application_id")
  // @ts-expect-error: only declared context columns exist
  void table.workspace_id
})

test("withAudit records who was acted for in user_id and who really acted in actor_id", async () => {
  const { db, sqlite } = setupDb()
  try {
    await withAudit(db, auditLogs, { userId: "user:grace", actorId: "apikey:butler" }).insert(users, {
      id: "u1",
      name: "Ada",
    })
    await withAudit(db, auditLogs, { userId: "user:grace" }).insert(users, { id: "u2", name: "Bob" })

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
