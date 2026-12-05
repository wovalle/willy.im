import { describe, expect, test } from "vitest"
import { z } from "zod"
import {
  createApp,
  declareService,
  method,
  rateLimit,
  tools,
  type CallEvent,
  type Limiter,
  type Principal,
} from "../src/index.js"
import { auth } from "./fixture.js"

/** A binding that lets `budget` calls per key through, and records the keys it saw. */
const binding = (budget: number) => {
  const spent = new Map<string, number>()
  const keys: string[] = []
  const limiter: Limiter = {
    async limit({ key }) {
      keys.push(key)
      const n = (spent.get(key) ?? 0) + 1
      spent.set(key, n)
      return { success: n <= budget }
    },
  }
  return Object.assign(limiter, { keys })
}

const user = (id: string): Principal => ({ id, grants: ["notes:*"], memberships: [] })

const notes = declareService(() => ({
  read: method(
    { summary: "Read.", permission: "notes:read", output: { ok: z.boolean() } },
    async () => ({ ok: true }),
  ),
  send: method(
    { summary: "Send.", permission: "notes:write", rateLimit: "LIMIT_SEND", output: { ok: z.boolean() } },
    async () => ({ ok: true }),
  ),
  ping: method(
    { summary: "Ping.", permission: "notes:read", rateLimit: false, output: { ok: z.boolean() } },
    async () => ({ ok: true }),
  ),
}))

const plain = declareService(() => ({
  hi: method({ summary: "Hi.", permission: "notes:read", output: { ok: z.boolean() } }, async () => ({ ok: true })),
}))

function setup(budgets = { general: 2, send: 1 }) {
  const env = { KIT_LIMIT: binding(budgets.general), LIMIT_SEND: binding(budgets.send) }
  const events: CallEvent<any>[] = []
  const app = createApp({
    auth,
    // The request's own bindings, the way an app passes its deps.
    context: () => ({ rateLimits: env }),
    services: { notes },
    onCall: (e) => {
      events.push(e)
    },
  })
  const call = async (who: Principal, name: string) => {
    const ctx = await app.context(who, null)
    return (await app.handle(new Request(`https://app.test/api/${name}`, { method: "POST" }), ctx))!
  }
  return { app, env, events, call }
}

describe("rate limits", () => {
  test("a call from outside spends KIT_LIMIT, and over the budget answers 429 with Retry-After", async () => {
    const { call, env } = setup()
    expect((await call(user("user:a"), "notes.read")).status).toBe(200)
    expect((await call(user("user:a"), "notes.read")).status).toBe(200)

    const limited = await call(user("user:a"), "notes.read")
    expect(limited.status).toBe(429)
    expect(limited.headers.get("Retry-After")).toBe("60")
    expect(await limited.json()).toMatchObject({ retryAfter: 60, error: expect.stringContaining("notes.read") })
    expect(env.KIT_LIMIT.keys).toEqual(["KIT_LIMIT:user:a", "KIT_LIMIT:user:a", "KIT_LIMIT:user:a"])
  })

  test("each caller has its own budget", async () => {
    const { call } = setup({ general: 1, send: 1 })
    expect((await call(user("user:a"), "notes.read")).status).toBe(200)
    expect((await call(user("user:a"), "notes.read")).status).toBe(429)
    expect((await call(user("user:b"), "notes.read")).status).toBe(200)
  })

  test("a method spends the binding it names, not KIT_LIMIT, and rateLimit: false spends nothing", async () => {
    const { call, env } = setup({ general: 5, send: 1 })
    expect((await call(user("user:a"), "notes.send")).status).toBe(200)
    expect((await call(user("user:a"), "notes.send")).status).toBe(429)
    expect((await call(user("user:a"), "notes.read")).status).toBe(200)
    for (let i = 0; i < 10; i++) expect((await call(user("user:a"), "notes.ping")).status).toBe(200)

    expect(env.LIMIT_SEND.keys).toEqual(["LIMIT_SEND:user:a", "LIMIT_SEND:user:a"])
    expect(env.KIT_LIMIT.keys).toEqual(["KIT_LIMIT:user:a"])
  })

  test("calls from the app itself never count", async () => {
    const { app, env } = setup({ general: 0, send: 0 })
    const ctx = await app.context(user("user:a"), null)
    const services = ctx.services as any
    expect(await services.notes.read()).toEqual({ ok: true })
    expect(await services.notes.send()).toEqual({ ok: true })
    expect(env.KIT_LIMIT.keys).toEqual([])
  })

  test("a denied caller gets its 403 and spends nothing", async () => {
    const { call, env } = setup()
    const reader: Principal = { id: "user:r", grants: ["notes:read"], memberships: [] }
    expect((await call(reader, "notes.send")).status).toBe(403)
    expect(env.LIMIT_SEND.keys).toEqual([])
  })

  test("a model reads the 429 as a tool error telling it to wait", async () => {
    const { app } = setup({ general: 0, send: 0 })
    const read = tools(app, await app.context(user("user:a"), null)).find((t) => t.name === "notes_read")!
    expect(await read.call({})).toEqual({
      ok: false,
      message:
        "rate limited: too many calls to notes.read. Wait up to 60 s before calling it again; other methods still work.",
    })
  })

  test("onCall sees the 429", async () => {
    const { call, events } = setup({ general: 0, send: 0 })
    await call(user("user:a"), "notes.read")
    expect(events.at(-1)).toMatchObject({ method: "read", ok: false, surface: "api" })
    expect((events.at(-1)!.error as Response).status).toBe(429)
  })

  test("a binding rateLimits doesn't return fails loudly instead of leaving the method unlimited", async () => {
    const app = createApp({
      auth,
      // Typed as having LIMIT_SEND, which the deployment forgot.
      context: () => ({ rateLimits: { KIT_LIMIT: binding(5) } as unknown as { KIT_LIMIT: Limiter; LIMIT_SEND: Limiter } }),
      services: { notes },
    })
    const ctx = await app.context(user("user:a"), null)
    await expect(
      app.handle(new Request("https://app.test/api/notes.send", { method: "POST" }), ctx),
    ).rejects.toThrow(/LIMIT_SEND/)
  })

  test("anonymous callers share one key unless rateLimitKey says otherwise", async () => {
    const env = { KIT_LIMIT: binding(10) }
    const open = declareService(() => ({
      hi: method({ summary: "Hi.", permission: "notes:read", output: { ok: z.boolean() } }, async () => ({ ok: true })),
    }))
    const app = createApp({
      auth,
      context: () => ({ rateLimits: env, ip: "203.0.113.9" }),
      services: { open },
      rateLimitKey: (ctx) => ctx.actor ?? `ip:${ctx.ip}`,
    })
    const ctx = await app.context(user("user:a"), null)
    await app.handle(new Request("https://app.test/api/open.hi", { method: "POST" }), ctx)
    expect(env.KIT_LIMIT.keys).toEqual(["KIT_LIMIT:user:a"])
  })

  test("a context without rateLimits limits nothing; with it, a missing KIT_LIMIT fails closed", async () => {
    const free = createApp({ auth, context: () => ({}), services: { open: plain } })
    const ctx = await free.context(user("user:a"), null)
    expect((await free.handle(new Request("https://app.test/api/open.hi", { method: "POST" }), ctx))!.status).toBe(200)

    // A context path that sets the field but lost the binding (an environment without it).
    const broken = createApp({
      auth,
      context: () => ({ rateLimits: {} as { KIT_LIMIT: Limiter } }),
      services: { open: plain },
    })
    const bctx = await broken.context(user("user:a"), null)
    await expect(
      broken.handle(new Request("https://app.test/api/open.hi", { method: "POST" }), bctx),
    ).rejects.toThrow(/KIT_LIMIT/)
  })

  test("each request spends its own bindings", async () => {
    const app = createApp({
      auth,
      context: (_kit, deps: { env: { KIT_LIMIT: Limiter } }) => ({ rateLimits: deps.env }),
      services: { open: plain },
    })
    const first = { KIT_LIMIT: binding(5) }
    const second = { KIT_LIMIT: binding(5) }
    await app.handle(new Request("https://app.test/api/open.hi", { method: "POST" }), await app.context(user("user:a"), null, { env: first }))
    await app.handle(new Request("https://app.test/api/open.hi", { method: "POST" }), await app.context(user("user:a"), null, { env: second }))
    expect([first.KIT_LIMIT.keys.length, second.KIT_LIMIT.keys.length]).toEqual([1, 1])
  })

  test("rateLimit() guards routes that aren't kit methods", async () => {
    const limiter = binding(1)
    expect(await rateLimit(limiter, "ip:1", "sign-in")).toBeNull()
    const limited = (await rateLimit(limiter, "ip:1", "sign-in"))!
    expect(limited.status).toBe(429)
    expect((await limited.json()).error).toContain("sign-in")
  })
})
