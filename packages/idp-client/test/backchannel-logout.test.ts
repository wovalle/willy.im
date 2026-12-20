import { describe, expect, it } from "vitest"

import { createAuthRoute } from "../src/react-router/index.js"
import { createHarness, type Harness } from "./helpers/harness.js"

/**
 * OIDC Back-Channel Logout, received: the IdP POSTs a signed logout token to
 * `<basePath>/backchannel-logout` and the app drops that person's sessions.
 * Tokens are signed with a real Ed25519 key the stub IdP publishes as its JWKS.
 */

const nowSeconds = (h: Harness) => Math.floor(h.now.getTime() / 1000)

function post(h: Harness, body: Record<string, string>) {
  const { action } = createAuthRoute(() => h.idp)
  return action({
    request: new Request("https://app.test/auth/backchannel-logout", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
    }),
  })
}

async function signedIn() {
  const h = createHarness()
  await h.login()
  await h.login() // a second browser
  expect(h.store.all()).toHaveLength(2)
  return h
}

const token = (h: Harness, claims: Record<string, unknown> = {}, header?: Record<string, unknown>) =>
  h.stub.logoutToken(claims, { iat: nowSeconds(h), header })

describe("POST /auth/backchannel-logout", () => {
  it("a genuine logout token ends every session of its subject, answering 200 uncached", async () => {
    const h = await signedIn()
    const res = await post(h, { logout_token: await token(h) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(h.store.all()).toHaveLength(0)
  })

  it("leaves other people's sessions alone", async () => {
    const h = await signedIn()
    const res = await post(h, { logout_token: await token(h, { sub: "someone_else" }) })
    expect(res.status).toBe(200)
    expect(h.store.all()).toHaveLength(2)
  })

  const rejects: [string, (h: Harness) => Promise<string>][] = [
    ["another client's audience", (h) => token(h, { aud: "other-client" })],
    ["another issuer", (h) => token(h, { iss: "https://evil.test/auth" })],
    ["no logout event", (h) => token(h, { events: undefined })],
    ["a nonce, as an ID token would carry", (h) => token(h, { nonce: "n-1" })],
    ["a stale iat", (h) => h.stub.logoutToken({}, { iat: nowSeconds(h) - 3600 })],
    ["no sub", (h) => token(h, { sub: undefined })],
    ["the wrong typ", (h) => token(h, {}, { typ: "JWT" })],
    ["a forged signature", async (h) => `${(await token(h)).slice(0, -4)}AAAA`],
  ]
  for (const [what, make] of rejects) {
    it(`refuses a token with ${what}: 400, and nobody is signed out`, async () => {
      const h = await signedIn()
      const res = await post(h, { logout_token: await make(h) })
      expect(res.status).toBe(400)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(((await res.json()) as { error: string }).error).toBe("invalid_request")
      expect(h.store.all()).toHaveLength(2)
    })
  }

  it("answers 400 when there is no logout_token at all", async () => {
    const h = await signedIn()
    expect((await post(h, {})).status).toBe(400)
  })

  it("is POST only: a GET is a 405 and logs nobody out", async () => {
    const h = await signedIn()
    const { loader } = createAuthRoute(() => h.idp)
    const res = await loader({ request: new Request(`https://app.test/auth/backchannel-logout?logout_token=${await token(h)}`) })
    expect(res.status).toBe(405)
    expect(h.store.all()).toHaveLength(2)
  })
})
