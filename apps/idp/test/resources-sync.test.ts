import { afterEach, beforeEach, describe, expect, it } from "vitest"

import * as schema from "../app/db/schema"
import type { IdpPrincipal } from "../app/lib/caller.server"
import { allResources, syncResources } from "../app/lib/claims.server"
import { bootstrapAdminKey, createApplication, kitContext } from "./helpers/fixtures"
import { createTestHarness, type TestHarness } from "./helpers/harness"

/**
 * `oauth_resource` is where the token endpoint looks up every `resource`. It is
 * kept by syncResources when an application changes (and by the daily cron),
 * never on the request path.
 */
describe("the resource registry", () => {
  let h: TestHarness
  let root: IdpPrincipal
  const BENDER_MCP = "https://bender.romo.fyi/mcp"
  const KASSO_MCP = "https://kasso.do/mcp"

  beforeEach(async () => {
    h = createTestHarness({ env: { IDP_EXTRA_DOMAINS: "idp.kasso.do" } })
    root = (await bootstrapAdminKey(h.ctx)).principal
    await createApplication(h.ctx, { app: "bender" })
    await createApplication(h.ctx, { app: "kasso" })
  })
  afterEach(() => h.close())

  const update = async (app: string, resources: string[]) =>
    (await kitContext(h.ctx, root, app)).services.applications.update({ resources })

  /** identifier → enabled. */
  const registry = async () =>
    Object.fromEntries(
      (await h.ctx.db.select().from(schema.oauthResource)).map((r) => [r.identifier, !r.disabled]),
    )

  it("has the IdP's own audience on every host, and each app's resources as soon as it declares them", async () => {
    await update("bender", [BENDER_MCP])
    expect(await registry()).toEqual({
      "http://localhost:5173/auth": true,
      "https://idp.kasso.do/auth": true,
      [BENDER_MCP]: true,
    })
  })

  it("disables a resource the app stops declaring, and enables it again when it comes back", async () => {
    await update("bender", [BENDER_MCP])
    await update("kasso", [KASSO_MCP])
    await update("bender", [])
    expect(await registry()).toMatchObject({ [BENDER_MCP]: false, [KASSO_MCP]: true })

    await update("bender", [BENDER_MCP])
    expect(await registry()).toMatchObject({ [BENDER_MCP]: true })
  })

  it("disables the resources of a deleted application", async () => {
    await update("kasso", [KASSO_MCP])
    await (await kitContext(h.ctx, root, "kasso")).services.applications.delete()
    expect(await registry()).toMatchObject({ [KASSO_MCP]: false })
  })

  it("ignores what a client that registered itself puts in its metadata", async () => {
    await h.ctx.db.insert(schema.oauthClient).values({
      id: "oc_dcr",
      clientId: "dcr-client",
      name: "Some MCP client",
      redirectUris: ["https://client.example/cb"],
      metadata: { resources: ["https://evil.example/mcp"] },
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    expect(await allResources(h.ctx.db)).not.toContain("https://evil.example/mcp")
    await syncResources(h.ctx)
    expect(await registry()).not.toHaveProperty(["https://evil.example/mcp"])
  })

  it("is idempotent", async () => {
    await update("bender", [BENDER_MCP])
    const once = await registry()
    await syncResources(h.ctx)
    await syncResources(h.ctx)
    expect(await registry()).toEqual(once)
    expect(await h.ctx.db.select().from(schema.oauthResource)).toHaveLength(3)
  })
})
