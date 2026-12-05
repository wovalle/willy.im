---
"@willyim/kit": minor
---

Rate limits take the request's bindings from the context: the context builder returns them in `rateLimits`, like any other dependency, instead of `createApp({ rateLimits })` holding a module-level object. Apps and tests no longer import `cloudflare:workers` for it, and each request spends its own bindings. Limits are on when the context has the field, and a binding missing from it throws. `createApp`'s `rateLimits` is removed; `rateLimitKey` stays.
