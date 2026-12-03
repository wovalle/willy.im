import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"

import * as schema from "../app/db/schema"
import { createAuthService } from "../app/lib/auth.server"
import { createApplication, createSession, createUser } from "./helpers/fixtures"
import { createTestHarness, type TestHarness } from "./helpers/harness"

/**
 * Someone with no name is asked for one between signing in and consent, through
 * the real authorize endpoint: what it depends on is how the oauth-provider
 * plugin pauses a request and resumes it.
 */
describe("the name step", () => {
  const ORIGIN = "http://localhost:5173"
  const REDIRECT_URI = "https://acme.test/callback"

  let h: TestHarness
  let auth: ReturnType<typeof createAuthService>
  let clientId: string

  beforeEach(async () => {
    h = createTestHarness()
    auth = createAuthService(h.ctx, ORIGIN)
    ;({ clientId } = await createApplication(h.ctx, { app: "acme", redirectUris: [REDIRECT_URI] }))
  })
  afterEach(() => h.close())

  const signIn = async (userId: string, impersonatedBy?: string) => {
    const { id } = await createSession(h.ctx, { userId, impersonatedBy })
    const [session] = await h.ctx.db.select().from(schema.session).where(eq(schema.session.id, id))
    const { authCookies, secret } = await auth.$context
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    )
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(session!.token))
    const value = `${session!.token}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`
    return `${authCookies.sessionToken.name}=${encodeURIComponent(value)}`
  }

  /** Where an authorize request sends the browser. */
  const authorize = async (cookie: string | null, extra: Record<string, string> = {}) => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      scope: "openid profile",
      state: "state-1",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      ...extra,
    })
    const res = await auth.handler(
      new Request(`${ORIGIN}/auth/oauth2/authorize?${query}`, {
        headers: { ...(cookie ? { cookie } : {}), accept: "text/html" },
      }),
    )
    expect(res.status).toBe(302)
    return new URL(res.headers.get("location")!, ORIGIN)
  }

  /** What the page's form posts, with the request on its URL attached by the client plugin. */
  const saveName = (cookie: string, name: string, page: URL) =>
    auth.handler(
      new Request(`${ORIGIN}/auth/update-user`, {
        method: "POST",
        headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ name, oauth_query: page.searchParams.toString() }),
      }),
    )

  it.each(["", "   "])("asks someone whose name is %j, then carries on to where they were going", async (name) => {
    const user = await createUser(h.ctx, { email: "ana@acme.test", name })
    const cookie = await signIn(user.id)

    const page = await authorize(cookie)
    expect(page.pathname).toBe("/name")
    expect(page.searchParams.get("client_id")).toBe(clientId)

    const res = await saveName(cookie, "Ana Pérez", page)
    expect(res.status).toBe(200)
    const next = new URL(((await res.json()) as { url: string }).url, ORIGIN)
    expect(next.pathname).toBe("/consent")
    expect(next.searchParams.get("state")).toBe("state-1")

    const [row] = await h.ctx.db.select().from(schema.user).where(eq(schema.user.id, user.id))
    expect(row!.name).toBe("Ana Pérez")
    expect((await authorize(cookie)).pathname).toBe("/consent")
  })

  it("asks again when what they saved is blank", async () => {
    const user = await createUser(h.ctx, { email: "ana@acme.test", name: "" })
    const cookie = await signIn(user.id)

    const res = await saveName(cookie, "  ", await authorize(cookie))

    expect(new URL(((await res.json()) as { url: string }).url, ORIGIN).pathname).toBe("/name")
  })

  it("never shows it to someone who has a name", async () => {
    const user = await createUser(h.ctx, { email: "ana@acme.test", name: "Ana" })
    expect((await authorize(await signIn(user.id))).pathname).toBe("/consent")
  })

  it("does not ask an admin to name the person they impersonate", async () => {
    const admin = await createUser(h.ctx, { email: "super@willy.im" })
    const user = await createUser(h.ctx, { email: "ana@acme.test", name: "" })
    expect((await authorize(await signIn(user.id, admin.id))).pathname).toBe("/consent")
  })

  it("leaves signed-out people on the login page, also when the app asks to create an account", async () => {
    expect((await authorize(null)).pathname).toBe("/login")
    expect((await authorize(null, { prompt: "create" })).pathname).toBe("/login")
  })
})
