import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"

import * as schema from "../app/db/schema"
import { appsOf } from "../app/lib/my-apps.server"
import { createApplication, createMember, createUser } from "./helpers/fixtures"
import { createTestHarness, type TestHarness } from "./helpers/harness"

describe("appsOf", () => {
  let h: TestHarness
  let ana: string
  beforeEach(async () => {
    h = createTestHarness()
    ana = (await createUser(h.ctx, { email: "ana@example.com" })).id
  })
  afterEach(() => h.close())

  const member = (app: string) => createMember(h.ctx, { app, userId: ana, role: "member" })
  const consent = (clientId: string) =>
    h.ctx.db.insert(schema.oauthConsent).values({ id: clientId, clientId, userId: ana, scopes: [] })
  const names = async () => (await appsOf(h.ctx, ana)).map((app) => app.name)

  it("lists the apps they belong to and the ones they have been in, by name", async () => {
    await createApplication(h.ctx, { app: "luchy", name: "Luchy" })
    const kasso = await createApplication(h.ctx, { app: "kasso", name: "Kasso", color: "#6a1f55" })
    await createApplication(h.ctx, { app: "lagom", name: "Lagom", allowSignup: true })
    expect(await names()).toEqual([])

    await member("luchy")
    await consent(kasso.clientId)
    expect(await appsOf(h.ctx, ana)).toEqual([
      { name: "Kasso", logo: null, color: "#6a1f55", href: `/continue?client_id=${kasso.clientId}` },
      expect.objectContaining({ name: "Luchy" }),
    ])
  })

  it("leaves out what isn't an app, or is off", async () => {
    const now = new Date()
    await h.ctx.db
      .insert(schema.oauthClient)
      .values({ id: "claude", clientId: "claude", name: "Claude", redirectUris: [], createdAt: now, updatedAt: now })
    const old = await createApplication(h.ctx, { app: "old" })
    await h.ctx.db.update(schema.oauthClient).set({ disabled: true }).where(eq(schema.oauthClient.clientId, old.clientId))
    await consent("claude")
    await consent(old.clientId)
    expect(await names()).toEqual([])
  })

  it("lists an app's other names, and the app itself only to its members", async () => {
    const redirectUris = ["https://bender.test/callback", "https://ink.test/callback"]
    const { clientId } = await createApplication(h.ctx, {
      app: "bender",
      name: "Bender",
      redirectUris,
      sites: [
        { host: "ink.test", name: "Ink", logo: null, color: null },
        { host: "gone.test", name: "Gone", logo: null, color: null },
      ],
    })
    await consent(clientId)
    const [ink, ...rest] = await appsOf(h.ctx, ana)
    expect(rest).toEqual([])
    expect(ink).toMatchObject({ name: "Ink" })
    expect(new URL(ink!.href, "https://idp.test").searchParams.get("redirect_uri")).toBe(redirectUris[1])

    await member("bender")
    expect(await names()).toEqual(["Bender", "Ink"])
  })
})
