import { sql } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { getApplicationByApp } from "../app/lib/admin.server"
import { listAuditForApp } from "../app/lib/audit.server"
import { lookSql } from "../scripts/look-sql.mjs"
import { createApplication, LOGO } from "./helpers/fixtures"
import { createTestHarness, type TestHarness } from "./helpers/harness"

/** The workflow that changes an app's look writes the registration with this SQL. */
describe("set-app-look", () => {
  let h: TestHarness
  beforeEach(async () => {
    h = createTestHarness()
    const sites = [
      { host: "other.test", name: "Other", logo: null, color: null },
      { host: "ink.test", name: "Ink", logo: null, color: "#2447c4" },
    ]
    await createApplication(h.ctx, { app: "bender", name: "Bender", color: "#31405f", permissions: ["chat"], sites })
    await createApplication(h.ctx, { app: "kasso", name: "Kasso" })
  })
  afterEach(() => h.close())

  /** Runs it, and says how many clients it changed. */
  const run = async (input: Parameters<typeof lookSql>[0]) => {
    const [update, audit] = lookSql(input)
    const changed = await h.ctx.db.all(sql.raw(update!))
    await h.ctx.db.run(sql.raw(audit!))
    return changed.length
  }
  const bender = () => getApplicationByApp(h.ctx, "bender")

  it("changes what it's given, and nothing else", async () => {
    const before = (await bender())!
    const quoted = LOGO.replace("<path", "<title>Bender's</title><path")
    expect(await run({ app: "bender", logo: quoted })).toBe(1)
    expect(await bender()).toEqual({ ...before, logo: quoted })
    expect(await run({ app: "bender", name: "Bender 2", color: "#112233" })).toBe(1)
    expect(await bender()).toEqual({ ...before, logo: quoted, name: "Bender 2", color: "#112233" })
    expect(await getApplicationByApp(h.ctx, "kasso")).toMatchObject({ name: "Kasso", logo: null, color: null })
    expect(await listAuditForApp(h.ctx, "bender")).toMatchObject([
      { operation: "update", rowId: before.clientId, actor: "workflow:set-app-look" },
      { operation: "update", rowId: before.clientId, actor: "workflow:set-app-look" },
    ])
  })

  it("changes an app's other name only at its address", async () => {
    const before = (await bender())!
    expect(await run({ app: "bender", host: "ink.test", logo: LOGO })).toBe(1)
    const [other, ink] = before.sites
    expect(await bender()).toEqual({ ...before, sites: [other, { ...ink, logo: LOGO }] })
  })

  it("changes nothing for an app or an address that isn't there", async () => {
    const before = await bender()
    expect(await run({ app: "nobody", logo: LOGO })).toBe(0)
    expect(await run({ app: "bender", host: "gone.test", logo: LOGO })).toBe(0)
    expect(await bender()).toEqual(before)
    expect(await listAuditForApp(h.ctx, "bender")).toEqual([])
  })

  it("refuses what applications.update refuses", () => {
    expect(() => lookSql({ app: "bender", logo: "https://acme.test/logo.svg" })).toThrow("an SVG")
    expect(() => lookSql({ app: "bender", color: "blue" })).toThrow("a color")
    expect(() => lookSql({ app: "bender" })).toThrow("Nothing to change")
  })
})
