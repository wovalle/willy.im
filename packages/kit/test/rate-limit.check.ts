// Compile-time tests for rate limits, checked by `npm run typecheck` (never executed).
// Every `@ts-expect-error` must fail to compile, or tsc reports it as unused.
import { z } from "zod"
import { createApp, declareService, method, type ContextInput, type Limiter } from "../src/index.js"
import { auth } from "./fixture.js"

declare const RateLimit: Limiter
type Env = { KIT_LIMIT: typeof RateLimit; LIMIT_SEND: typeof RateLimit; DB: string }
type Deps = { env: Env }

const send = declareService(() => ({
  send: method({ summary: "Send.", permission: "notes:write", rateLimit: "LIMIT_SEND" }, async () => {}),
  free: method({ summary: "Free.", permission: "notes:read", rateLimit: false, output: { ok: z.boolean() } }, async () => ({ ok: true })),
}))
const typo = declareService(() => ({
  send: method({ summary: "Send.", permission: "notes:write", rateLimit: "LIMIT_SNED" }, async () => {}),
}))
const notALimiter = declareService(() => ({
  send: method({ summary: "Send.", permission: "notes:write", rateLimit: "DB" }, async () => {}),
}))

// A context builder declared on its own, as apps write it.
const context = (_kit: ContextInput, deps: Deps) => ({
  rateLimits: { KIT_LIMIT: deps.env.KIT_LIMIT, LIMIT_SEND: deps.env.LIMIT_SEND },
})
createApp({ auth, context, services: { send } })
// @ts-expect-error a binding the context doesn't have
createApp({ auth, context, services: { typo } })

// Inline, with its parameters typed: the names still come through. (Left for createApp to
// type, `_kit` makes the builder context-sensitive and the check runs before it is inferred.)
createApp({ auth, context: (_kit: ContextInput, deps: Deps) => ({ rateLimits: deps.env }), services: { send } })
// @ts-expect-error a binding the context doesn't have, inline too
createApp({ auth, context: (_kit: ContextInput, deps: Deps) => ({ rateLimits: deps.env }), services: { typo } })
// @ts-expect-error DB is in env, but it isn't a rate limit binding
createApp({ auth, context: (_kit: ContextInput, deps: Deps) => ({ rateLimits: deps.env }), services: { notALimiter } })

// @ts-expect-error a method names a limit, but the context returns no rateLimits
createApp({ auth, context: () => ({}), services: { send } })

// @ts-expect-error rateLimits must have the KIT_LIMIT every other method spends
createApp({ auth, context: (_kit: ContextInput, deps: Deps) => ({ rateLimits: { LIMIT_SEND: deps.env.LIMIT_SEND } }), services: { send } })
