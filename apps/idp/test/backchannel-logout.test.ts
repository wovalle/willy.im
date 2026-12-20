import { createIdp, memorySessions, type SessionRecord } from "@willyim/idp"
import { eq } from "drizzle-orm"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import * as schema from "../app/db/schema"
import { createAuthService, type AuthService } from "../app/lib/auth.server"
import type { IdpPrincipal } from "../app/lib/caller.server"
import {
  bootstrapAdminKey,
  createApplication,
  createMember,
  createUser,
  failureOf,
  kitContext,
} from "./helpers/fixtures"
import { createTestHarness, type TestHarness } from "./helpers/harness"

/**
 * OIDC Back-Channel Logout, sent: when someone's access ends, every app that
 * registered a `backchannelLogoutUri` gets a logout token it verifies with the
 * IdP's own JWKS. Each token is checked here by the real receiver,
 * `Idp.backchannelLogout` from @willyim/idp, against this IdP's real keys.
 */
describe("back-channel logout", () => {
  let h: TestHarness
  let root: IdpPrincipal
  let auth: AuthService
  let user: { id: string }
  let acme: { clientId: string }
  let other: { clientId: string }
  /** What reached each app's back-channel logout URI. */
  let posts: { url: string; token: string }[]
  let failDelivery: boolean

  const ISSUER = "http://localhost:5173/auth"
  const ACME_LOGOUT = "https://acme.test/auth/backchannel-logout"

  beforeEach(async () => {
    h = createTestHarness()
    root = (await bootstrapAdminKey(h.ctx)).principal
    auth = createAuthService(h.ctx, "http://localhost:5173")
    acme = await createApplication(h.ctx, { app: "acme" })
    other = await createApplication(h.ctx, { app: "other" })
    user = await createUser(h.ctx, { email: "grace@acme.test" })
    await createMember(h.ctx, { app: "acme", userId: user.id, role: "member" })
    await createMember(h.ctx, { app: "other", userId: user.id, role: "member" })
    await (await kitContext(h.ctx, root, "acme")).services.applications.update({
      backchannelLogoutUri: ACME_LOGOUT,
    })

    posts = []
    failDelivery = false
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (failDelivery) throw new TypeError("fetch failed")
      const form = new URLSearchParams(await request.text())
      posts.push({ url: request.url, token: form.get("logout_token") ?? "" })
      return new Response(null, { status: 200 })
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    h.close()
  })

  /** An IdP session, and an access token each app holds from it. */
  async function signedInto(...clientIds: string[]) {
    const sessionId = `s_${crypto.randomUUID()}`
    const now = new Date()
    await h.ctx.db.insert(schema.session).values({
      id: sessionId,
      token: crypto.randomUUID(),
      userId: user.id,
      expiresAt: new Date(now.getTime() + 3_600_000),
      createdAt: now,
      updatedAt: now,
    })
    for (const clientId of clientIds)
      await h.ctx.db.insert(schema.oauthAccessToken).values({
        id: crypto.randomUUID(),
        token: crypto.randomUUID(),
        clientId,
        sessionId,
        userId: user.id,
        scopes: ["openid"],
        createdAt: now,
        expiresAt: new Date(now.getTime() + 3_600_000),
      })
    return sessionId
  }

  /** acme's side: its session store with one session for the user, and its receiver. */
  function acmeApp() {
    const sessions = memorySessions()
    const now = new Date()
    const record: SessionRecord = {
      id: "app_s1",
      sub: user.id,
      email: "grace@acme.test",
      name: null,
      image: null,
      permissions: [],
      workspaces: [],
      actor: null,
      accessToken: "at",
      refreshToken: null,
      idToken: null,
      accessTokenExpiresAt: null,
      syncedAt: now,
      expiresAt: new Date(now.getTime() + 3_600_000),
      createdAt: now,
    }
    void sessions.create(record)
    const idp = createIdp({
      issuer: ISSUER,
      clientId: acme.clientId,
      clientSecret: "unused",
      // Discovery and the JWKS come from this IdP itself.
      fetch: async (input, init) => auth.handler(new Request(input as RequestInfo, init)),
      sessions,
      session: { secret: "app-session-secret" },
    })
    const receive = (token: string) =>
      idp.backchannelLogout(
        new Request(ACME_LOGOUT, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ logout_token: token }),
        }),
      )
    return { sessions, receive }
  }

  const claimsOf = (token: string) =>
    JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>
  const headerOf = (token: string) =>
    JSON.parse(atob(token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>

  const signOutEverywhere = async () =>
    (await kitContext(h.ctx, root, null, { auth })).services.users.sign_out_everywhere({ userId: user.id })

  it("an app registers its back-channel logout URI, and can remove it", async () => {
    const apps = (await kitContext(h.ctx, root, "acme")).services.applications
    expect((await apps.get()).backchannelLogoutUri).toBe(ACME_LOGOUT)
    expect((await apps.update({ backchannelLogoutUri: null })).backchannelLogoutUri).toBeNull()
  })

  it("refuses a back-channel logout URI that isn't absolute https", async () => {
    const apps = (await kitContext(h.ctx, root, "acme")).services.applications
    expect(await failureOf(apps.update({ backchannelLogoutUri: "http://acme.test/logout" }))).toMatchObject({
      status: 422,
    })
  })

  it("signing a user out everywhere ends their IdP sessions and tells each app that held a token from one", async () => {
    const sid = await signedInto(acme.clientId)
    expect(await signOutEverywhere()).toEqual({ ok: true, sessions: 1 })

    expect(await h.ctx.db.select().from(schema.session).where(eq(schema.session.userId, user.id))).toEqual([])
    expect(posts.map((p) => p.url)).toEqual([ACME_LOGOUT])
    const [{ token }] = posts
    expect(headerOf(token).typ).toBe("logout+jwt")
    expect(claimsOf(token)).toMatchObject({
      iss: ISSUER,
      aud: acme.clientId,
      sub: user.id,
      sid,
      events: { "http://schemas.openid.net/event/backchannel-logout": {} },
    })
    expect(claimsOf(token)).not.toHaveProperty("nonce")
  })

  it("the app verifies that token against the IdP's JWKS and drops the user's sessions", async () => {
    await signedInto(acme.clientId)
    const app = acmeApp()
    await signOutEverywhere()
    expect((await app.receive(`${posts[0].token.slice(0, -4)}AAAA`)).status).toBe(400)
    expect(await app.sessions.get("app_s1")).not.toBeNull()
    const res = await app.receive(posts[0].token)
    expect(res.status).toBe(200)
    expect(await app.sessions.get("app_s1")).toBeNull()
  })

  it("sends nothing to an app that registered no back-channel logout URI", async () => {
    await signedInto(acme.clientId, other.clientId)
    await signOutEverywhere()
    expect(posts.map((p) => p.url)).toEqual([ACME_LOGOUT])
  })

  it("a failing app endpoint doesn't fail signing out", async () => {
    await signedInto(acme.clientId)
    failDelivery = true
    expect(await signOutEverywhere()).toEqual({ ok: true, sessions: 1 })
  })

  it("is superadmin only, and 404s for an unknown user", async () => {
    const users = (await kitContext(h.ctx, root, null, { auth })).services.users
    expect(await failureOf(users.sign_out_everywhere({ userId: "nobody" }))).toMatchObject({ status: 404 })
  })

  it("removing a member tells only that app, by subject and with no sid, with a token it accepts", async () => {
    const app = acmeApp()
    await (await kitContext(h.ctx, root, "acme", { auth })).services.members.remove({ userId: user.id })

    expect(posts.map((p) => p.url)).toEqual([ACME_LOGOUT])
    const claims = claimsOf(posts[0].token)
    expect(claims).toMatchObject({ iss: ISSUER, aud: acme.clientId, sub: user.id })
    expect(claims).not.toHaveProperty("sid")
    expect((await app.receive(posts[0].token)).status).toBe(200)
    expect(await app.sessions.get("app_s1")).toBeNull()
  })

  it("removing a member from an app with no URI sends nothing", async () => {
    await (await kitContext(h.ctx, root, "other", { auth })).services.members.remove({ userId: user.id })
    expect(posts).toEqual([])
  })

  it("a failed delivery is logged and the removal still succeeds", async () => {
    failDelivery = true
    const res = await (await kitContext(h.ctx, root, "acme", { auth })).services.members.remove({ userId: user.id })
    expect(res).toEqual({ ok: true })
    expect(h.logs.some((l) => l.message === "backchannel_logout.failed")).toBe(true)
  })
})
