---
"@willyim/kit": minor
---

Rate limits for calls from outside (`/api`, tools, MCP), on Cloudflare's Workers Rate Limiting binding. `createApp({ rateLimits: env })` makes every such call spend `KIT_LIMIT` per caller; a method spends another binding with `rateLimit: "LIMIT_SEND"`, or none with `rateLimit: false`. Binding names are checked at compile time. Over the budget a call gets a 429 with `Retry-After`. `rateLimit(limiter, key)` gives the same 429 to routes that aren't methods. Opt-in: apps without `rateLimits` don't change.
