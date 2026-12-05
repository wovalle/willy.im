import type { Limiter } from "@willyim/kit"
import { describe, expect, it } from "vitest"

import { signInRateLimited } from "../app/lib/sign-in-limits.server"

const binding = (budget: number) => {
  const spent = new Map<string, number>()
  const keys: string[] = []
  const limiter: Limiter = {
    async limit({ key }) {
      keys.push(key)
      spent.set(key, (spent.get(key) ?? 0) + 1)
      return { success: spent.get(key)! <= budget }
    },
  }
  return Object.assign(limiter, { keys })
}

const post = (path: string, body: object = {}, ip = "203.0.113.7") =>
  new Request(`https://idp.willy.im${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  })

describe("sign-in limits", () => {
  it("count codes sent to one address, whatever its case", async () => {
    const limiters = { SIGN_IN_EMAIL_LIMIT: binding(1), SIGN_IN_IP_LIMIT: binding(10) }
    const send = (email: string, ip?: string) =>
      signInRateLimited(post("/auth/email-otp/send-verification-otp", { email, type: "sign-in" }, ip), limiters)

    expect(await send("Ana@Example.com")).toBeNull()
    const limited = (await send("ana@example.com", "198.51.100.1"))!
    expect(limited.status).toBe(429)
    expect(limited.headers.get("Retry-After")).toBe("60")
    expect(limiters.SIGN_IN_EMAIL_LIMIT.keys).toEqual(["email:ana@example.com", "email:ana@example.com"])
  })

  it("count sends and verifies from one IP", async () => {
    const limiters = { SIGN_IN_EMAIL_LIMIT: binding(10), SIGN_IN_IP_LIMIT: binding(2) }
    expect(await signInRateLimited(post("/auth/email-otp/send-verification-otp", { email: "a@x.do" }), limiters)).toBeNull()
    expect(await signInRateLimited(post("/auth/sign-in/email-otp", { email: "a@x.do", otp: "1" }), limiters)).toBeNull()
    expect((await signInRateLimited(post("/auth/sign-in/email-otp", { email: "a@x.do", otp: "2" }), limiters))!.status).toBe(429)
    expect(await signInRateLimited(post("/auth/sign-in/email-otp", { otp: "3" }, "198.51.100.2"), limiters)).toBeNull()
  })

  it("leave every other request alone, and spend nothing on it", async () => {
    const limiters = { SIGN_IN_EMAIL_LIMIT: binding(0), SIGN_IN_IP_LIMIT: binding(0) }
    expect(await signInRateLimited(post("/auth/oauth2/token"), limiters)).toBeNull()
    expect(await signInRateLimited(new Request("https://idp.willy.im/auth/jwks"), limiters)).toBeNull()
    expect(limiters.SIGN_IN_IP_LIMIT.keys).toEqual([])
  })

  it("limit nothing without the bindings (tests, local dev)", async () => {
    expect(await signInRateLimited(post("/auth/sign-in/email-otp", { otp: "1" }), {})).toBeNull()
  })
})
