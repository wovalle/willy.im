import { afterEach, beforeEach, describe, expect, it } from "vitest"

import * as schema from "../app/db/schema"
import { createAuthService } from "../app/lib/auth.server"
import { hashClientSecret } from "../app/lib/client-secret.server"
import type { IdpPrincipal } from "../app/lib/caller.server"
import { bootstrapAdminKey, createApplication, kitContext } from "./helpers/fixtures"
import { createTestHarness, type TestHarness } from "./helpers/harness"

/**
 * The token endpoint against `oauth_resource` itself, end to end: the plugin is
 * not told the resources, it looks each one up in the table syncResources keeps.
 */
describe("a token for a resource", () => {
  let h: TestHarness
  let root: IdpPrincipal
  const BENDER_MCP = "https://bender.romo.fyi/mcp"
  const SECRET = "s3cret-s3cret-s3cret"

  beforeEach(async () => {
    h = createTestHarness()
    root = (await bootstrapAdminKey(h.ctx)).principal
    await createApplication(h.ctx, { app: "bender" })
    await (await kitContext(h.ctx, root, "bender")).services.applications.update({ resources: [BENDER_MCP] })
    await h.ctx.db.insert(schema.oauthClient).values({
      id: "oc_machine",
      clientId: "machine",
      clientSecret: await hashClientSecret(SECRET),
      name: "Machine",
      redirectUris: [],
      grantTypes: ["client_credentials"],
      scopes: ["openid"],
      clientCredentialsScopes: ["openid"],
      tokenEndpointAuthMethod: "client_secret_post",
      metadata: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  })
  afterEach(() => h.close())

  const token = (resource: string) =>
    createAuthService(h.ctx, "http://localhost:5173").handler(
      new Request("http://localhost:5173/auth/oauth2/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "client_credentials", client_id: "machine", client_secret: SECRET, resource }),
      }),
    )

  it("is issued for a declared resource, with it as the audience", async () => {
    const res = await token(BENDER_MCP)
    expect(res.status).toBe(200)
    const { access_token } = (await res.json()) as { access_token: string }
    const claims = JSON.parse(atob(access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))
    expect([claims.aud].flat()).toContain(BENDER_MCP)
  })

  it("is refused for a resource nobody declares, or one that was removed", async () => {
    expect(((await (await token("https://nobody.example/mcp")).json()) as { error: string }).error).toBe("invalid_target")
    await (await kitContext(h.ctx, root, "bender")).services.applications.update({ resources: [] })
    expect(((await (await token(BENDER_MCP)).json()) as { error: string }).error).toBe("invalid_target")
  })
})
