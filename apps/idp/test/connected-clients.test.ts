import { createHash } from "node:crypto"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { eq } from "drizzle-orm"

import * as schema from "../app/db/schema"
import { syncResources } from "../app/lib/claims.server"
import { createAuthService, type AuthService } from "../app/lib/auth.server"
import { consentClient } from "../app/lib/consent.server"
import { bootstrapAdminKey, createApplication, failureOf, kitContext } from "./helpers/fixtures"
import { createTestHarness, type TestHarness } from "./helpers/harness"

const ORIGIN = "http://localhost:5173"
const VERIFIER = "a-code-verifier-that-is-long-enough-for-pkce-0123456789"

/** What each publishes at its client_id, as of December 2026. */
const CLAUDE = {
  client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
  client_name: "Claude",
  client_uri: "https://claude.ai",
  redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
}
const CLAUDE_CODE = {
  ...CLAUDE,
  client_id: "https://claude.ai/oauth/claude-code-client-metadata",
  client_name: "Claude Code",
  application_type: "native",
  redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
}

/** Connecting Claude to an app, against the real Better Auth handler; only the two documents are stubbed. */
describe("connected clients", () => {
  let h: TestHarness
  let auth: AuthService
  let cookies: Map<string, string>
  let fetched: string[]

  beforeEach(async () => {
    h = createTestHarness({ env: { IDP_EXTRA_DOMAINS: "idp.acme.dev" } })
    auth = createAuthService(h.ctx, ORIGIN)
    cookies = new Map()
    fetched = []
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const { url } = new Request(input, init)
      fetched.push(url)
      const document = [CLAUDE, CLAUDE_CODE].find((d) => d.client_id === url)
      return document ? Response.json(document) : new Response(null, { status: 404 })
    })
    for (const app of ["ink", "bender"])
      await createApplication(h.ctx, { app, allowSignup: true, resources: [resourceOf(app)] })
    await syncResources(h.ctx)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    h.close()
  })

  const resourceOf = (app: string) => `https://${app}.test/mcp`

  async function send(path: string, body?: object | URLSearchParams): Promise<Response> {
    const form = body instanceof URLSearchParams
    const headers = new Headers({
      ...(!form && { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") }),
      ...(body && !form && { "content-type": "application/json", origin: ORIGIN, "sec-fetch-mode": "cors" }),
      ...(!body && { accept: "text/html", "sec-fetch-mode": "navigate" }),
    })
    const res = await auth.handler(
      new Request(new URL(path, ORIGIN), {
        method: body ? "POST" : "GET",
        headers,
        body: form ? body : body && JSON.stringify(body),
      }),
    )
    for (const cookie of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!
      if (value) cookies.set(name, value)
      else cookies.delete(name)
    }
    return res
  }

  async function signIn(email: string) {
    cookies.clear()
    await send("/auth/email-otp/send-verification-otp", { email, type: "sign-in" })
    const [{ value }] = await h.ctx.db
      .select({ value: schema.verification.value })
      .from(schema.verification)
      .where(eq(schema.verification.identifier, `sign-in-otp-${email}`))
    const res = await send("/auth/sign-in/email-otp", { email, otp: value.split(":")[0], name: "Ana" })
    expect(res.status).toBe(200)
  }

  const authorize = (clientId: string, redirectUri: string, app: string) =>
    send(
      `/auth/oauth2/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: "openid profile email offline_access",
        resource: resourceOf(app),
        state: "s",
        code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"),
        code_challenge_method: "S256",
      })}`,
    )

  const token = (fields: Record<string, string>) => send("/auth/oauth2/token", new URLSearchParams(fields))

  /** Connects `clientId` to `app` as whoever is signed in: its refresh token. */
  async function connect(clientId: string, redirectUri: string, app: string): Promise<string> {
    const asked = new URL((await authorize(clientId, redirectUri, app)).headers.get("location")!, ORIGIN)
    let back = asked
    if (asked.pathname === "/consent") {
      const allowed = await send("/auth/oauth2/consent", { accept: true, oauth_query: asked.search.slice(1) })
      back = new URL(((await allowed.json()) as { url: string }).url)
    }
    expect(back.href).toContain(redirectUri)
    const res = await token({
      grant_type: "authorization_code",
      client_id: clientId,
      code: back.searchParams.get("code")!,
      redirect_uri: redirectUri,
      code_verifier: VERIFIER,
      resource: resourceOf(app),
    })
    expect(res.status).toBe(200)
    return ((await res.json()) as { refresh_token: string }).refresh_token
  }

  const refresh = async (clientId: string, refreshToken: string) => {
    const res = await token({ grant_type: "refresh_token", client_id: clientId, refresh_token: refreshToken })
    return { status: res.status, body: (await res.json()) as { refresh_token?: string; error?: string } }
  }

  const asAdmin = async () =>
    (await kitContext(h.ctx, (await bootstrapAdminKey(h.ctx)).principal, null)).services

  const [claudeBack] = CLAUDE.redirect_uris

  it("Claude is one client and Claude Code another, however many connect", async () => {
    await signIn("ana@example.com")
    await connect(CLAUDE.client_id, claudeBack, "ink")
    await connect(CLAUDE.client_id, claudeBack, "bender")
    await connect(CLAUDE_CODE.client_id, "http://localhost:51234/callback", "ink")
    await signIn("luis@example.com")
    await connect(CLAUDE.client_id, claudeBack, "ink")

    const services = await asAdmin()
    const { clients: list } = await services.clients.list()
    expect(list.map((c) => [c.name, c.host, c.source, c.people, c.connections]).sort()).toEqual([
      ["Claude Code", "claude.ai", "document", 1, 1],
      ["Claude", "claude.ai", "document", 2, 3],
    ])
    expect(list.every((c) => c.lastUsedAt)).toBe(true)
    expect((await services.applications.list()).applications.map((a) => a.app).sort()).toEqual(["bender", "ink"])
  })

  it("tells clients they may say who they are with a URL", async () => {
    const metadata = await (await send("/auth/.well-known/openid-configuration")).json()
    expect(metadata).toMatchObject({ client_id_metadata_document_supported: true })
    expect((metadata as { token_endpoint_auth_methods_supported: string[] }).token_endpoint_auth_methods_supported).toContain("none")
  })

  it("asks for no document in its own domains", async () => {
    await authorize("https://elsewhere.dev/client", "https://elsewhere.dev/callback", "ink")
    await authorize("https://tool.acme.dev/client", "https://tool.acme.dev/callback", "ink")
    expect(fetched).toEqual(["https://elsewhere.dev/client"])
  })

  it("says Claude Code answers on this computer, whatever port it picked", async () => {
    await signIn("ana@example.com")
    await connect(CLAUDE_CODE.client_id, "http://localhost:51234/callback", "ink")
    const host = async (redirect: string) => (await consentClient(h.ctx, CLAUDE_CODE.client_id, redirect)).host
    expect(await host("http://localhost:60001/callback")).toBe("localhost:60001")
    expect(await host("http://localhost:60001/other")).toBe("claude.ai")
    expect(await host("https://evil.test/callback")).toBe("claude.ai")
  })

  it("ends one connection when its spent token comes back, not every one of that person's", async () => {
    await signIn("ana@example.com")
    const ink = await connect(CLAUDE.client_id, claudeBack, "ink")
    const bender = await connect(CLAUDE.client_id, claudeBack, "bender")

    const next = (await refresh(CLAUDE.client_id, ink)).body.refresh_token!
    expect(await refresh(CLAUDE.client_id, ink)).toMatchObject({ status: 400, body: { error: "invalid_grant" } })
    expect((await refresh(CLAUDE.client_id, next)).status).toBe(400)
    expect((await refresh(CLAUDE.client_id, bender)).status).toBe(200)
  })

  it("deletes the ones that are asked, with their connections, and never an application", async () => {
    await signIn("ana@example.com")
    const kept = await connect(CLAUDE.client_id, claudeBack, "ink")
    const registered = await send("/auth/oauth2/register", {
      client_name: "Claude",
      redirect_uris: [claudeBack],
      token_endpoint_auth_method: "none",
    })
    const { client_id: old } = (await registered.json()) as { client_id: string }
    const ended = await connect(old, claudeBack, "ink")

    const services = await asAdmin()
    const [ink] = (await services.applications.list()).applications
    expect((await failureOf(services.clients.delete({ clientIds: [old, ink.clientId] }))).status).toBe(404)
    expect((await services.clients.list()).clients).toHaveLength(2)

    expect(await services.clients.delete({ clientIds: [old] })).toEqual({ deleted: 1 })
    expect((await services.clients.list()).clients.map((c) => c.clientId)).toEqual([CLAUDE.client_id])
    expect((await refresh(old, ended)).status).toBeGreaterThanOrEqual(400)
    expect((await refresh(CLAUDE.client_id, kept)).status).toBe(200)
  })
})
