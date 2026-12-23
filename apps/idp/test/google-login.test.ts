import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { eq } from "drizzle-orm"

import * as schema from "../app/db/schema"
import { createAuthService, type AuthService } from "../app/lib/auth.server"
import { googleRunsMailbox } from "../app/lib/google.server"
import { createApplication, createUser } from "./helpers/fixtures"
import { createTestHarness, type TestHarness } from "./helpers/harness"

const ORIGIN = "http://localhost:5173"
const KEYS = { GOOGLE_CLIENT_ID: "google-client", GOOGLE_CLIENT_SECRET: "google-secret" }

type GoogleAccount = { sub: string; email: string; email_verified?: boolean; hd?: string; name?: string }
const ANA: GoogleAccount = { sub: "g-ana", email: "ana@gmail.com", name: "Ana Pérez" }

/**
 * The whole trip, against the real Better Auth handler: an app's authorize
 * request, /login, Google (its token endpoint is stubbed; nothing else is), and
 * back through the callback.
 */
describe("Google login", () => {
  let h: TestHarness
  let auth: AuthService
  let cookies: Map<string, string>
  /** Who is signed in at Google when the callback's code is exchanged. */
  let atGoogle: GoogleAccount

  const setup = (env: Record<string, string> = KEYS) => {
    h = createTestHarness({ env })
    auth = createAuthService(h.ctx, ORIGIN)
  }

  beforeEach(() => {
    cookies = new Map()
    atGoogle = ANA
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (request.url !== "https://oauth2.googleapis.com/token") throw new Error(`unexpected fetch: ${request.url}`)
      const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
      const claims = { iss: "https://accounts.google.com", aud: KEYS.GOOGLE_CLIENT_ID, email_verified: true, ...atGoogle }
      return Response.json({
        access_token: "at",
        token_type: "Bearer",
        expires_in: 3600,
        id_token: `${part({ alg: "RS256" })}.${part(claims)}.sig`,
      })
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    h.close()
  })

  /** One request from the person's browser, which keeps its cookies. */
  async function send(url: string, body?: object): Promise<Response> {
    const headers = new Headers({
      cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
      ...(body
        ? { "content-type": "application/json", origin: ORIGIN, "sec-fetch-mode": "cors" }
        : { accept: "text/html", "sec-fetch-mode": "navigate" }),
    })
    const res = await auth.handler(
      new Request(new URL(url, ORIGIN), { method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body) }),
    )
    for (const cookie of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!
      if (value) cookies.set(name, value)
      else cookies.delete(name)
    }
    return res
  }

  const location = (res: Response) => new URL(res.headers.get("location")!, ORIGIN)

  /** An app sends the person to sign in: the /login URL they land on. */
  async function appAsksToSignIn(clientId: string, app: string) {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: `https://${app}.test/callback`,
      scope: "openid profile email",
      state: "app-state",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
    })
    const login = location(await send(`/auth/oauth2/authorize?${query}`))
    expect(login.pathname).toBe("/login")
    return login
  }

  /** "Continue with Google" on `login`, as the page and its client plugin send it; then Google sends them back. */
  async function continueWithGoogle(login: URL, answer: Record<string, string> = { code: "google-code" }) {
    const started = await send("/auth/sign-in/social", {
      provider: "google",
      callbackURL: "/",
      errorCallbackURL: login.href,
      ...(login.searchParams.has("sig") && { oauth_query: login.search.slice(1) }),
    })
    expect(started.status).toBe(200)
    const { url } = (await started.json()) as { url: string }
    const google = new URL(url)
    expect(google.origin).toBe("https://accounts.google.com")
    expect(google.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/auth/callback/google`)
    return comeBack(google, answer)
  }

  const comeBack = (google: URL, answer: Record<string, string> = { code: "google-code" }) =>
    send(`/auth/callback/google?${new URLSearchParams({ ...answer, state: google.searchParams.get("state")! })}`)

  const users = () => h.ctx.db.select().from(schema.user)
  const googleAccounts = () => h.ctx.db.select().from(schema.account).where(eq(schema.account.providerId, "google"))
  const signedInAs = async () =>
    (await auth.api.getSession({ headers: new Headers({ cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") }) }))
      ?.user.email ?? null

  it("ends at the app that started it, with a code for that app", async () => {
    setup()
    const { clientId } = await createApplication(h.ctx, { app: "ink", allowSignup: true })
    const consent = location(await continueWithGoogle(await appAsksToSignIn(clientId, "ink")))

    expect(consent.pathname).toBe("/consent")
    expect(consent.searchParams.get("client_id")).toBe(clientId)
    expect(await signedInAs()).toBe("ana@gmail.com")

    const allowed = await send("/auth/oauth2/consent", { accept: true, oauth_query: consent.search.slice(1) })
    const app = new URL(((await allowed.json()) as { url: string }).url)
    expect(app.origin + app.pathname).toBe("https://ink.test/callback")
    expect(app.searchParams.get("state")).toBe("app-state")
    expect(app.searchParams.get("code")).toBeTruthy()
  })

  it("lands on the console when no app started it", async () => {
    setup()
    expect(location(await continueWithGoogle(new URL("/login", ORIGIN))).pathname).toBe("/")
    expect(await signedInAs()).toBe("ana@gmail.com")
  })

  describe("on an invite-only app", () => {
    it("creates no account for someone who isn't invited, and says so on the same sign-in page", async () => {
      setup()
      const { clientId } = await createApplication(h.ctx, { app: "closed" })
      const login = await appAsksToSignIn(clientId, "closed")
      const back = location(await continueWithGoogle(login))

      expect(back.pathname).toBe("/login")
      expect(back.searchParams.get("error")).toBe("signup_not_allowed")
      // Still the app's request, so another way in ends at the app too.
      expect(back.searchParams.get("client_id")).toBe(clientId)
      expect(back.searchParams.get("sig")).toBe(login.searchParams.get("sig"))
      expect(await users()).toHaveLength(0)
      expect(await googleAccounts()).toHaveLength(0)
      expect(await signedInAs()).toBeNull()
    })

    it("isn't talked out of it by another app's client_id on the callback", async () => {
      setup()
      const closed = await createApplication(h.ctx, { app: "closed" })
      const open = await createApplication(h.ctx, { app: "open", allowSignup: true })
      const back = location(
        await continueWithGoogle(await appAsksToSignIn(closed.clientId, "closed"), {
          code: "google-code",
          client_id: open.clientId,
        }),
      )
      expect(back.searchParams.get("error")).toBe("signup_not_allowed")
      expect(await users()).toHaveLength(0)
    })

    it("lets an invited address in, and makes it a member", async () => {
      setup()
      const { clientId } = await createApplication(h.ctx, { app: "closed" })
      await h.ctx.db.insert(schema.applicationInvitation).values({
        applicationId: "closed",
        email: "ana@gmail.com",
        token: "tok",
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      const next = location(await continueWithGoogle(await appAsksToSignIn(clientId, "closed")))
      expect(next.pathname).toBe("/consent")
      const members = await h.ctx.db.select().from(schema.applicationMember)
      expect(members.map((m) => m.applicationId)).toEqual(["closed"])
    })

    it("lets in someone who already has an account", async () => {
      setup()
      const { clientId } = await createApplication(h.ctx, { app: "closed" })
      await createUser(h.ctx, { email: "ana@gmail.com" })
      expect(location(await continueWithGoogle(await appAsksToSignIn(clientId, "closed"))).pathname).toBe("/consent")
    })
  })

  describe("which account it opens", () => {
    it("the one with the same Gmail address, and it keeps the name they had", async () => {
      setup()
      const ana = await createUser(h.ctx, { email: "ana@gmail.com", name: "Ana" })
      await continueWithGoogle(new URL("/login", ORIGIN))
      expect(await users()).toMatchObject([{ id: ana.id, name: "Ana" }])
      expect(await googleAccounts()).toMatchObject([{ userId: ana.id, accountId: "g-ana" }])
    })

    it("the same one after they change their Google address", async () => {
      setup()
      await continueWithGoogle(new URL("/login", ORIGIN))
      cookies.clear()
      atGoogle = { ...ANA, email: "ana.new@example.com" }
      await continueWithGoogle(new URL("/login", ORIGIN))
      expect(await users()).toHaveLength(1)
      expect(await signedInAs()).toBe("ana@gmail.com")
    })

    it("none by an address Google doesn't run: neither someone else's account nor a new one", async () => {
      setup()
      await createUser(h.ctx, { email: "super@willy.im" })
      for (const email of ["super@willy.im", "new@example.com"]) {
        atGoogle = { sub: `g-${email}`, email }
        const back = location(await continueWithGoogle(new URL("/login", ORIGIN)))
        expect(back.pathname + back.search).toContain("/login?error=google_email_unconfirmed")
      }
      expect(await users()).toHaveLength(1)
      expect(await googleAccounts()).toHaveLength(0)
      expect(await signedInAs()).toBeNull()
    })
  })

  it("connects from the account page whatever its address, and opens that account afterwards", async () => {
    setup()
    const willy = await createUser(h.ctx, { email: "ana@gmail.com" })
    await continueWithGoogle(new URL("/login", ORIGIN))
    await h.ctx.db.delete(schema.account)

    atGoogle = { sub: "g-work", email: "ana@work.example" }
    const { headers, response } = await auth.api.linkSocialAccount({
      body: { provider: "google", callbackURL: "/account", errorCallbackURL: "/account" },
      headers: new Headers({ cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") }),
      returnHeaders: true,
    })
    for (const cookie of headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!
      cookies.set(name, value)
    }
    const back = location(await comeBack(new URL(response.url)))
    expect(back.pathname + back.search).toBe("/account")
    expect(await googleAccounts()).toMatchObject([{ userId: willy.id, accountId: "g-work" }])

    cookies.clear()
    await continueWithGoogle(new URL("/login", ORIGIN))
    expect(await signedInAs()).toBe("ana@gmail.com")
  })

  it("comes back to the same page when they cancel at Google", async () => {
    setup()
    const { clientId } = await createApplication(h.ctx, { app: "ink", allowSignup: true })
    const back = location(await continueWithGoogle(await appAsksToSignIn(clientId, "ink"), { error: "access_denied" }))
    expect(back.pathname).toBe("/login")
    expect(back.searchParams.get("error")).toBe("access_denied")
    expect(back.searchParams.get("client_id")).toBe(clientId)
  })

  it("sends a callback nobody can place to /login, not to a stock error page", async () => {
    setup()
    const back = location(await send("/auth/callback/google?code=x&state=unknown"))
    expect(back.href).toMatch(/^http:\/\/localhost:5173\/login\?error=/)
  })

  it("is off without both keys", async () => {
    for (const env of [{ GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" }, { ...KEYS, GOOGLE_CLIENT_SECRET: "" }]) {
      setup(env)
      const res = await send("/auth/sign-in/social", { provider: "google", callbackURL: "/" })
      expect(res.status).toBe(404)
      h.close()
    }
    setup()
  })

  it("Discord never creates an account, even when a request asks it to", async () => {
    setup({ DISCORD_CLIENT_ID: "discord", DISCORD_CLIENT_SECRET: "secret" })
    expect(auth.options.socialProviders).toMatchObject({ discord: { disableSignUp: true } })
    expect(auth.options.socialProviders).not.toHaveProperty("google")
  })
})

describe("googleRunsMailbox", () => {
  it("is Gmail and Workspace domains, verified", () => {
    expect(googleRunsMailbox({ email: "Ana@Gmail.com", email_verified: true })).toBe(true)
    expect(googleRunsMailbox({ email: "ana@acme.test", email_verified: true, hd: "acme.test" })).toBe(true)
  })

  it("is not an outside address, a lookalike, or an unverified one", () => {
    expect(googleRunsMailbox({ email: "ana@acme.test", email_verified: true })).toBe(false)
    expect(googleRunsMailbox({ email: "ana@notgmail.com", email_verified: true })).toBe(false)
    expect(googleRunsMailbox({ email: "ana@gmail.com", email_verified: false })).toBe(false)
    expect(googleRunsMailbox(undefined)).toBe(false)
  })
})
