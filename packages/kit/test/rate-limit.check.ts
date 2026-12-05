// Compile-time tests for rate limits, checked by `npm run typecheck` (never executed).
// Every `@ts-expect-error` must fail to compile, or tsc reports it as unused.
import { z } from "zod"
import { createApp, declareService, method, type Limiter } from "../src/index.js"
import { auth } from "./fixture.js"

declare const RateLimit: Limiter
type Env = { KIT_LIMIT: typeof RateLimit; LIMIT_SEND: typeof RateLimit; DB: string }
declare const env: Env

const svc = (limit: string) =>
  declareService(() => ({
    m: method({ summary: "M.", permission: "notes:read", rateLimit: limit as "LIMIT_SEND" }, async () => {}),
  }))

const send = declareService(() => ({
  send: method({ summary: "Send.", permission: "notes:write", rateLimit: "LIMIT_SEND" }, async () => {}),
  free: method({ summary: "Free.", permission: "notes:read", rateLimit: false, output: { ok: z.boolean() } }, async () => ({ ok: true })),
}))

// a binding the app has: fine
createApp({ auth, context: () => ({ env }), services: { send }, rateLimits: env })

const typo = declareService(() => ({
  send: method({ summary: "Send.", permission: "notes:write", rateLimit: "LIMIT_SNED" }, async () => {}),
}))
// @ts-expect-error a binding the app doesn't have
createApp({ auth, context: () => ({ env }), services: { typo }, rateLimits: env })

const notALimiter = declareService(() => ({
  send: method({ summary: "Send.", permission: "notes:write", rateLimit: "DB" }, async () => {}),
}))
// @ts-expect-error DB is in env, but it isn't a rate limit binding
createApp({ auth, context: () => ({ env }), services: { notALimiter }, rateLimits: env })

// @ts-expect-error a method names a limit, but the app has no rateLimits
createApp({ auth, context: () => ({ env }), services: { send } })

// @ts-expect-error rateLimits must return the KIT_LIMIT every other method spends
createApp({ auth, context: () => ({ env }), services: { send }, rateLimits: { LIMIT_SEND: env.LIMIT_SEND } })

export { svc }
