import Database from "better-sqlite3"
import { asc } from "drizzle-orm"
import { drizzle } from "drizzle-orm/better-sqlite3"
import { beforeEach, describe, expect, test } from "vitest"

import { createD1AuditEventsInstallSql, d1AuditEventsTable } from "../../src/audit/d1/index.js"
import { auditCalls } from "../../src/audit/d1-runtime/index.js"
import { createApp, type CallEvent, type Principal } from "../../src/index.js"
import { auth, context, member, reset, services, status } from "../fixture.js"

/**
 * `auditCalls`: an `onCall` that writes one audit_events row per successful
 * call that changed something, attributed to the person it was done for and,
 * when someone else acted, to them too.
 */

const contextColumns = [{ column: "workspace_id" }] as const
const auditEvents = d1AuditEventsTable({ contextColumns: [...contextColumns] })

function setup(options: { failInsert?: boolean } = {}) {
  const sqlite = new Database(":memory:")
  const db = drizzle({ client: sqlite })
  sqlite.exec(createD1AuditEventsInstallSql({ contextColumns: [...contextColumns] }))
  const logged: CallEvent<any>[] = []
  const app = createApp({
    auth,
    context,
    services,
    onCall: auditCalls({
      db: () => (options.failInsert ? { insert: () => ({ values: () => ({ run: async () => Promise.reject(new Error("disk full")) }) }) } as never : db),
      table: auditEvents,
      context: (ctx) => ({ workspace_id: ctx.tenantId }),
      next: (e) => {
        logged.push(e)
      },
    }),
  })
  const rows = () => db.select().from(auditEvents).orderBy(asc(auditEvents.id)).all()
  return { app, rows, logged }
}

const grace = (grants: Parameters<typeof member>[1]): Principal => member("w1", grants)
const viaButler = (grants: Parameters<typeof member>[1]): Principal => ({
  ...member("w1", grants),
  actor: { id: "apikey:butler" },
})

describe("auditCalls", () => {
  beforeEach(reset)

  test("records a successful write: name, who it was for, input, surface, the output's id as subject, the context columns", async () => {
    const { app, rows } = setup()
    const ctx = await app.context(grace(["notes:write"]), "w1")
    await ctx.services.notes.create({ title: "Lunch", pages: 1 })

    const [row] = rows()
    expect(row).toMatchObject({
      name: "notes.create",
      user_id: "user:u1",
      actor_id: null,
      subject_type: "notes",
      subject_id: "2",
      workspace_id: "w1",
    })
    expect(JSON.parse(row!.data!)).toEqual({ input: { title: "Lunch", pages: 1 }, surface: "direct" })
  })

  test("records who really acted in actor_id when an agent acts for the person", async () => {
    const { app, rows } = setup()
    const ctx = await app.context(viaButler(["notes:write"]), "w1")
    await ctx.services.notes.create({ title: "Lunch", pages: 1 })
    expect(rows()[0]).toMatchObject({ user_id: "user:u1", actor_id: "apikey:butler" })
  })

  test("records nothing for readOnly methods, failed calls, or calls between operations", async () => {
    const { app, rows } = setup()
    const reader = await app.context(grace(["notes:read", "tags:read"]), "w1")
    await reader.services.notes.snapshot({ id: "1" }) // readOnly
    expect(await status(reader.services.notes.create({ title: "x", pages: 1 }))).toBe(403)
    await reader.services.tags.forNote({ id: "1" }) // calls notes.get internally

    expect(rows().map((r) => r.name)).toEqual(["tags.forNote"])
  })

  test("a write whose output has no id has no subject", async () => {
    const { app, rows } = setup()
    const ctx = await app.context(grace(["notes:write"]), "w1")
    await ctx.services.notes.remove({ id: "1" })
    expect(rows()[0]).toMatchObject({ name: "notes.remove", subject_type: null, subject_id: null })
  })

  test("truncates a long input", async () => {
    const { app, rows } = setup()
    const ctx = await app.context(grace(["notes:write"]), "w1")
    await ctx.services.notes.create({ title: "x".repeat(10_000), pages: 1 })
    const { input } = JSON.parse(rows()[0]!.data!)
    expect(typeof input).toBe("string")
    expect(input.length).toBe(8_193)
  })

  test("runs next for every call, and a failed insert never fails the call", async () => {
    const { app, logged } = setup({ failInsert: true })
    const ctx = await app.context(grace(["notes:write", "notes:read"]), "w1")
    expect(await ctx.services.notes.create({ title: "x", pages: 1 })).toMatchObject({ id: "2" })
    await ctx.services.notes.snapshot({ id: "1" })
    expect(logged.map((e) => [e.method, e.hints.readOnly ?? false, e.ok])).toEqual([
      ["create", false, true],
      ["snapshot", true, true],
    ])
    expect(logged[0]?.output).toEqual({ id: "2", title: "x" })
  })
})
