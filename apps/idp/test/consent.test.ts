import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createRoutesStub } from "react-router"

import * as consent from "../app/routes/consent"
import * as inviteAccept from "../app/routes/invite.accept"
import * as schema from "../app/db/schema"
import type { AuthService } from "../app/lib/auth.server"
import { clientDisplayName } from "../app/lib/client-display"
import { openedApps } from "../app/lib/consent.server"
import { createApplication, createUser } from "./helpers/fixtures"
import { createTestHarness, routerContext, type TestHarness } from "./helpers/harness"

/**
 * The consent screen names the client by what it registered, never by its
 * client_id — the loader looks the client up, and the page renders that.
 */
describe("consent screen", () => {
  let h: TestHarness
  beforeEach(() => {
    h = createTestHarness()
  })
  afterEach(() => h.close())

  /** An OAuth client with a GUID client_id, the shape production mints. */
  const seedClient = async (fields: { name?: string | null; icon?: string; redirectUris: string[] }) => {
    const clientId = crypto.randomUUID()
    await h.ctx.db.insert(schema.oauthClient).values({
      id: crypto.randomUUID(),
      clientId,
      name: fields.name ?? null,
      icon: fields.icon ?? null,
      redirectUris: fields.redirectUris,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    return clientId
  }

  /** Runs the loader on a consent URL as the plugin builds it, and renders the page with its data. */
  const render = async (query: Record<string, string>, headers: Record<string, string> = {}) => {
    const url = `https://idp.willy.im/consent?${new URLSearchParams({ scope: "openid profile email", ...query })}`
    const loaderData = await consent.loader({
      request: new Request(url, { headers }),
      context: routerContext({ ...h.ctx, services: { auth: signedInAs(ANA) } }),
    } as never)
    const Page = () =>
      createElement(consent.default, { loaderData } as unknown as Parameters<typeof consent.default>[0])
    const Stub = createRoutesStub([{ path: "/consent", Component: Page }])
    const html = renderToStaticMarkup(createElement(Stub, { initialEntries: ["/consent"] }))
    return { loaderData, html, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") }
  }

  const ANA = { id: "user_ana", name: "Ana Pérez", email: "ana@example.com" }
  const signedInAs = (user: typeof ANA | null) =>
    ({
      api: { getSession: async () => (user ? { user, session: { impersonatedBy: null } } : null) },
    }) as unknown as AuthService

  it("shows the registered name and not the client_id", async () => {
    const clientId = await seedClient({
      name: "Acme Invoices",
      redirectUris: ["https://invoices.acme.test/auth/callback"],
    })
    const { loaderData, html } = await render({
      client_id: clientId,
      redirect_uri: "https://invoices.acme.test/auth/callback",
    })

    expect(loaderData.client).toMatchObject({ name: "Acme Invoices", host: "invoices.acme.test", icon: null })
    expect(html).toContain("Acme Invoices")
    expect(html).toContain("invoices.acme.test")
    expect(html).toContain("Your email")
    expect(html).toContain("ana@example.com")
    expect(html).toContain("You&#x27;ll go back to invoices.acme.test")
    expect(html.replace(/<[^>]*>/g, " ")).not.toContain(clientId)
  })

  it("explains more the first time than to someone it knows", async () => {
    const { clientId } = await createApplication(h.ctx, { app: "ink", name: "Ink" })
    const first = await render({ client_id: clientId })
    expect(first.text).toContain("All set, Ana. Ink will know this about you. Shall I open?")
    expect(first.text).toContain("Next time, come with this same email.")

    await createUser(h.ctx, ANA)
    const other = await createApplication(h.ctx, { app: "kasso" })
    await h.ctx.db.insert(schema.oauthConsent).values({ id: "c", clientId: other.clientId, userId: ANA.id, scopes: [] })
    const known = await render({ client_id: clientId })
    expect(known.text).toContain("Hi, Ana. I know you already.")
    expect(known.text).not.toContain("Next time")
  })

  it("names a nameless client (dynamic registration, e.g. claude.ai) by its host", async () => {
    const clientId = await seedClient({ redirectUris: ["https://claude.ai/api/mcp/auth_callback"] })
    const { loaderData, html } = await render({ client_id: clientId })

    expect(loaderData.client.name).toBe("claude.ai")
    expect(loaderData.client.host).toBeNull()
    expect(html).toContain("claude.ai")
    expect(html.replace(/<[^>]*>/g, " ")).not.toContain(clientId)
  })

  it("says that Claude can act as the person in the app it asks for, in their language", async () => {
    await createApplication(h.ctx, { app: "bender", name: "Bender" })
    const [row] = await h.ctx.db.select().from(schema.oauthClient)
    await h.ctx.db.update(schema.oauthClient).set({
      metadata: { ...(row!.metadata as object), resources: ["https://bender.test/mcp"] },
    })
    const clientId = await seedClient({ name: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] })
    const request = {
      client_id: clientId,
      resource: "https://bender.test/mcp",
      scope: "openid profile email offline_access",
    }

    const es = await render(request, { "accept-language": "es-DO" })
    expect(es.text).toContain("Claude quiere conectarse a Bender")
    expect(es.text).toContain("Lo pide claude.ai")
    expect(es.text).toContain("Podrá usar Bender como si fueras tú")
    expect(es.text).toContain("también cuando no estés")
    expect(es.text).toContain("También va a saber tu nombre y tu correo.")
    expect(es.text).toContain("ana@example.com")
    expect(es.text).toContain("Conectar Claude")

    const en = await render({ ...request, scope: "openid" })
    expect(en.text).toContain("It can use Bender as you")
    expect(en.text).not.toContain("when you&#x27;re away")
    expect(en.text).not.toContain("It will also know")
  })

  it("says so when the client runs on the person's own computer", async () => {
    const clientId = await seedClient({ name: "Claude Code", redirectUris: ["http://localhost:53211/callback"] })
    const { text } = await render({ client_id: clientId, resource: "http://localhost:5173/auth" })
    expect(text).toContain("Claude Code wants to connect to Guachi")
    expect(text).toContain("Requested by an app on this computer")
  })

  it("lets another account answer the same request, and asks who is there first", async () => {
    const clientId = await seedClient({ name: "Acme", redirectUris: ["https://acme.test/cb"] })
    const { loaderData } = await render({ client_id: clientId, sig: "s" })
    const login = new URL(loaderData.login, "https://idp.willy.im")
    expect([login.pathname, login.searchParams.get("client_id"), login.searchParams.get("sig")]).toEqual([
      "/login",
      clientId,
      "s",
    ])

    const nobody: unknown = await consent
      .loader({
        request: new Request(`https://idp.willy.im/consent?client_id=${clientId}&sig=s`),
        context: routerContext({ ...h.ctx, services: { auth: signedInAs(null) } }),
      } as never)
      .catch((e: unknown) => e)
    expect((nobody as Response).headers.get("location")).toBe(`/login?client_id=${clientId}&sig=s`)
  })

  it("never echoes an unknown client_id back", async () => {
    const { loaderData, html } = await render({ client_id: "11111111-2222-3333-4444-555555555555" })
    expect(loaderData.client).toMatchObject({ name: "An application", host: null, icon: null, own: false })
    expect(html.replace(/<[^>]*>/g, " ")).not.toContain("11111111-2222-3333-4444-555555555555")
  })

  it("shows an https icon, and drops any other", async () => {
    const https = await seedClient({
      name: "Acme",
      icon: "https://acme.test/logo.png",
      redirectUris: ["https://acme.test/cb"],
    })
    expect((await render({ client_id: https })).html).toContain('href="https://acme.test/logo.png"')

    const insecure = await seedClient({
      name: "Acme",
      icon: "http://acme.test/logo.png",
      redirectUris: ["https://acme.test/cb"],
    })
    expect((await render({ client_id: insecure })).loaderData.client.icon).toBeNull()
  })

  it("names the host from the registration, not an unregistered redirect_uri on the query", async () => {
    const clientId = await seedClient({ name: "Acme", redirectUris: ["https://acme.test/cb"] })
    const { loaderData } = await render({ client_id: clientId, redirect_uri: "https://evil.test/cb" })
    expect(loaderData.client.host).toBe("acme.test")
  })
})

describe("consent for an app, and for Claude", () => {
  let h: TestHarness
  beforeEach(() => {
    h = createTestHarness()
  })
  afterEach(() => h.close())

  it("knows which apps a request opens up: the owners of its resources", async () => {
    const bender = await createApplication(h.ctx, { app: "bender", name: "Bender" })
    const [row] = await h.ctx.db.select().from(schema.oauthClient)
    await h.ctx.db.update(schema.oauthClient).set({
      metadata: { ...(row!.metadata as object), resources: ["https://bender.test/mcp"] },
    })
    const opens = async (clientId: string | null, ...resources: string[]) =>
      (await openedApps(h.ctx, clientId, resources)).map((app) => app.name)

    expect(await opens("claude", "https://bender.test/mcp")).toEqual(["Bender"])
    // Its own resource, nothing new.
    expect(await opens(bender.clientId, "https://bender.test/mcp")).toEqual([])
    // Guachi's own API, and one nobody declared.
    expect(await opens("claude", "http://localhost:5173/auth")).toEqual(["Guachi"])
    expect(await opens("claude", "https://unknown.test/mcp")).toEqual(["unknown.test"])
    expect(await opens("claude")).toEqual([])
  })
})

describe("clientDisplayName (console list, app header, invite page)", () => {
  it("is the trimmed name, else the client's host, else a generic label — never the client_id", () => {
    expect(clientDisplayName({ name: "  Acme  ", redirectUris: ["https://acme.test/cb"] })).toBe("Acme")
    expect(clientDisplayName({ name: " ", uri: "https://www.acme.test", redirectUris: ["https://cb.acme.test/x"] })).toBe(
      "www.acme.test",
    )
    expect(clientDisplayName({ name: null, redirectUris: ["https://claude.ai/api/mcp/auth_callback"] })).toBe("claude.ai")
    expect(clientDisplayName({ name: null, redirectUris: ["myapp://callback"] })).toBe("An application")
  })
})

describe("an invitation's link", () => {
  let h: TestHarness
  beforeEach(() => {
    h = createTestHarness()
  })
  afterEach(() => h.close())

  const invite = (expiresIn = 86_400_000) =>
    h.ctx.db.insert(schema.applicationInvitation).values({
      applicationId: "acme",
      email: "friend@example.com",
      token: "tok",
      expiresAt: new Date(Date.now() + expiresIn),
    })

  /** Where the link leads, or what the page says when it leads nowhere. */
  const open = async (user: { id: string; email: string } | null = null) => {
    const auth = {
      api: { getSession: async () => (user ? { user, session: { impersonatedBy: null } } : null) },
    } as unknown as AuthService
    const answer: unknown = await inviteAccept
      .loader({
        request: new Request("https://idp.willy.im/invite/accept?token=tok"),
        context: routerContext({
          ...h.ctx,
          services: { auth },
          cloudflare: { ctx: { waitUntil: (p: Promise<unknown>) => void p.catch(() => {}) } },
        }),
      } as never)
      .catch((e: unknown) => e)
    return answer instanceof Response ? answer.headers.get("location")! : (answer as { state: string }).state
  }

  it("ends in the app that invited them, signed in or not", async () => {
    const { clientId } = await createApplication(h.ctx, {
      app: "acme",
      redirectUris: ["https://acme.test/auth/callback"],
    })
    await invite()
    const into = `/continue?client_id=${clientId}`

    const friend = await createUser(h.ctx, { email: "friend@example.com" })
    const stranger = await createUser(h.ctx, { email: "stranger@example.com" })
    for (const user of [null, stranger]) {
      const login = new URL(await open(user), "https://idp.willy.im")
      expect(login.pathname).toBe("/login")
      expect(Object.fromEntries(login.searchParams)).toEqual({ email: "friend@example.com", next: into, invite: "tok" })
    }

    expect(await open(friend)).toBe(into)
    expect(await h.ctx.db.select().from(schema.applicationMember)).toHaveLength(1)
  })

  it("says so when it no longer works", async () => {
    expect(await open()).toBe("invalid")
    await invite(-1000)
    expect(await open()).toBe("expired")
  })
})
