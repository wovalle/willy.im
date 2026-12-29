# @willyim/kit

**Write a capability once. Call it from your UI, your HTTP API, MCP and any agent.**

Website: [willy.im/kit](https://willy.im/kit)

You declare services made of typed methods. Each method has a contract: what it does, who
may call it, where it exists, what goes in and what comes out. kit binds every method to the
caller of a request and serves the same methods to:

- your React Router loaders and actions, in process
- an HTTP API, with OpenAPI 3.1 and `llms.txt` filtered per caller
- an MCP server
- any agent runtime (Claude Agent SDK, AI SDK, …), through one neutral tool list

Permissions, roles and row scoping are built in, and `@willyim/kit/idp` covers login, API keys
and bearer tokens through the willy.im IdP.

```sh
npm install @willyim/kit zod
```

## Thirty seconds

```ts
// app/permissions.ts
import { definePermissions } from "@willyim/kit"

export const auth = definePermissions({
  permissions: ["notes:read", "notes:write"],
  roles: { owner: ["notes:read", "notes:write"], viewer: ["notes:read"] },
})
```

```ts
// app/services/notes.ts
import { declareService, fail, method } from "@willyim/kit"
import { z } from "zod"

export const notes = declareService((ctx) => ({
  get: method(
    {
      summary: "Get one note by id",
      permission: "notes:read",
      input: { id: z.string() },
      output: { id: z.string(), title: z.string() },
    },
    async ({ id }) => {
      const row = await ctx.db.query.notes.findFirst({ where: ctx.scope.note({ id }) })
      return row ?? fail(404, "no such note")
    },
  ),
}))
```

```ts
// app/app.ts
import { createApp, type ContextInput } from "@willyim/kit"

// kit resolves the caller; you add the rest. Scope rows by the tenant.
const context = ({ caller }: ContextInput) => ({ db, scope: policies(caller) })
export const services = { notes }
export const app = createApp({
  name: "notes",
  description: "Personal notes.",
  auth,
  context,
  services,
})

declare module "@willyim/kit" {
  interface Register {
    auth: typeof auth
    context: typeof context
    services: typeof services
  }
}
```

Then use it from every surface. Build the principal from the request (see "Principals and
tenants") and pick the tenant there:

```ts
// a React Router loader
export const loader = async ({ request, params }) =>
  (await app.context(await principalFrom(request), params.workspace)).services.notes.get({
    id: params.id,
  })

// HTTP: POST /api/notes.get, GET /openapi.json, GET /llms.txt (null for any other path)
const response = await app.handle(request, await app.context(principal, tenantId))
// …or with the tenant in the path: POST /w/acme/api/notes.get
const scoped = await app.handle(request, await app.context(principal, "acme"), { basePath: "/w/acme" })

// MCP: you bring the transport
import { toMcpServer } from "@willyim/kit/mcp"
const server = toMcpServer(app, await app.context(principal, tenantId))

// any agent runtime
import { tools } from "@willyim/kit"
for (const t of tools(app, ctx)) runtime.register(t.name, t.description, t.inputZod, t.call)
```

## Concepts

| Concept       | What it is                                                                                                                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **App**       | `createApp({ name, description, auth, context, services, onCall?, discovery?: { anonymous?, auth? }, views? })`. Holds every service.                                                                      |
| **Principal** | `{ id, grants, memberships: [{ tenantId, grants }], actor? }`: who is calling, as plain data you build per request. Cron and queues are a principal too.                                                   |
| **Context**   | `app.context(principal, tenantId, ...args)`, once per request, MCP session, agent turn or cron run: `caller`, `tenantId`, `actor`, whatever your builder adds, and its services, each built on first read. |
| **Register**  | The `declare module "@willyim/kit"` block. It gives `ctx`, grants and `ctx.services` their types everywhere.                                                                                               |
| **Service**   | `declareService((ctx) => ({ ... }))`. Plain functions inside stay private; only `method(...)` entries are public. The factory runs the first time `ctx.services.<name>` is read, once per context.         |
| **Method**    | `method(contract, fn)`. Each call runs, in order: `when`, the permission (calls that enter the app only), input validation, your function, the output check (edges only), then `onCall`.                   |
| **Collection** | `collection({ row, fields, where, sorts, load, … })`: a list method with one grammar (`where`, `select`, `sort`, `limit`, `cursor`/`page`) and one output (`{ rows, query, next }`). See [Collections](#collections). |
| **Caller**    | `ctx.caller`: `{ has, require, granted, grants, isSuperadmin, principal, tenantId, kind? }`. `kind: "anonymous"` marks a caller with no credentials.                                                       |
| **Policies**  | `definePolicies({ note: (caller) => ({ workspaceId: caller.tenantId }) })`. Row scoping as plain data: `ctx.scope.note({ id })`.                                                                           |

### The contract

```ts
method({
  summary: "One line. An agent reads it to choose the method.",
  description: "Optional. Paragraphs: rules, examples, edge cases.",
  permission: "notes:write",           // who may call it; "*" or { resource: "thread" }
  input: { title: z.string() },        // a zod schema or a plain shape; omit for no input
  output: { id: z.string() },          // required if it returns a value; omit for none
  when: (ctx) => ctx.thread !== null,  // optional: where it exists; omit for everywhere
  hints: { readOnly: false, destructive: false, idempotent: true }, // optional, MCP annotations
  name: "note_create",                 // optional tool name; default service_method
  ui: { view: "note" },                // optional: MCP Apps view for the result (see MCP Apps)
}, async (input) => { ... })
```

- **`permission` is about who; `when` is about where.** When `when` is false the method
  doesn't exist in that context: it's missing from discovery, `tools()` and MCP, and a direct
  call gets the same 404 "no method" error as a typo. It's checked before the permission, so a
  hidden method never reveals that it exists.
- **`permission: { resource: "thread" }`** lets in anyone holding at least one `thread:<id>`
  grant (or `thread:*`, or `*`), so such callers see the method. The body then checks the id:
  ``ctx.caller.require(`thread:${id}`)``.
- **`permission: "*"`** is for superadmins only: holding every permission isn't enough.
  Discovery shows it as `superadmin`, and only to superadmins. Use it instead of checking
  `isSuperadmin` by hand.
- **The output is checked at compile time and at the edges.** `createApp` fails to type-check
  if a method returns something its `output` rejects. At run time, `/api`, `tools()` and MCP
  validate the return and strip it to the contract, so an internal column never leaves; a
  return the contract rejects is an error there. In process (`ctx.services`) the output isn't
  parsed: you get the method's value as is.
- **`registry(app)` checks the app:** a bad or duplicate tool name (1-64 letters, digits, `_` or
  `-`), a view `views` doesn't declare, or a factory that touches `ctx` while building throws.
  `createApp` doesn't build it (that would run every factory on every cold start); the
  adapters and discovery build it on first use. Call `registry(app)` in a test so these fail
  in CI.
- **At run time, an object input whose fields are all optional may be omitted**, in process as
  over `/api` (an empty body) and MCP: it parses as `{}`. The types still ask a plain method's
  caller for the argument; a [collection](#collections) types its input as optional.
- **Dates:** outputs send `z.date()` as an ISO string. Inputs arrive as JSON, so take dates as
  `z.coerce.date()` or `z.iso.datetime()`; a plain `z.date()` input accepts no JSON value.

### Errors

- A call over its rate limit gets a 429 with `Retry-After` ([Rate limits](#rate-limits)).
- `fail(400 | 401 | 403 | 404 | 409 | 422 | 502, message)` throws a JSON `Response`. React Router
  renders it, `/api` returns it as is, `tools()` and MCP turn it into a failure with that message.
  422: the input parses but names something that doesn't exist (an unknown scope); 502: a service
  the method depends on failed.
- A missing permission throws a 403 `Response`; invalid input a 400 `{ error, fields }`, with
  errors on the input as a whole under `fields._`.
- Any other thrown error is a bug, not a message: `/api` rethrows it, and `tools()` and MCP
  answer `internal error (<id>)` and log the error with that id. Only `Response`s reach callers.
- `safe(method, formData)` returns `{ ok: true, value } | { ok: false, errors }` for forms.

### `onCall`

```ts
createApp({ ..., onCall: ({ service, method, ctx, input, hints, internal, surface, ok, output, error, ms }) => audit.log(...) })
```

Fires once per call, from every surface, with the outcome: denied, invalid, failed or done.
`surface` says where it came from (`api`, `tools`, `direct`, `internal`). `internal` is true for a call one operation made to another (see
[Calls between operations](#calls-between-operations)), false for a call that entered the
app; `ctx` is the context `app.context` returned either way. It's awaited before the call
returns, so an audit write isn't lost when a Worker's response ends. A method hidden by
`when` doesn't fire it. `hints` are the method's declared hints (`{}` without any); `output` is
what the caller got, on success. If `onCall` throws, the call still succeeds and the error is logged. Without an `onCall`, kit
logs one `call` line per call ([Logging](#calls-are-logged-by-default)); `logCall` is that
default, to compose with your own. To audit every call, see [Auditing calls](#auditing-calls).

### Rate limits

Calls from outside (`/api`, `tools()`, MCP) can spend a budget per caller, kept by Cloudflare's
[Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
binding: no database, no writes. Each binding fixes its limit and window (10 or 60 s) in `wrangler.jsonc`.
A `namespace_id` is shared by every Worker in the account that names it, so give each app its own:

```jsonc
"ratelimits": [
  { "name": "KIT_LIMIT",  "namespace_id": "1001", "simple": { "limit": 120, "period": 60 } },
  { "name": "LIMIT_SEND", "namespace_id": "1002", "simple": { "limit": 10,  "period": 60 } }
]
```

The context builder returns the request's bindings in `rateLimits`, like any other dependency.
Pass only the limiters, not the whole `env`:

```ts
const context = (kit: ContextInput, deps: { env: Env }) => ({
  ...,
  rateLimits: { KIT_LIMIT: deps.env.KIT_LIMIT, LIMIT_SEND: deps.env.LIMIT_SEND },
})

list: method({ ... }, ...)                           // spends KIT_LIMIT
send: method({ ..., rateLimit: "LIMIT_SEND" }, ...)  // spends its own binding
ping: method({ ..., rateLimit: false }, ...)         // spends nothing
```

- Names are checked at `createApp`: a `rateLimit` the context's `rateLimits` doesn't have, a
  binding that isn't a rate limit, a `rateLimit` without `rateLimits`, or `rateLimits` without
  `KIT_LIMIT`, is a compile error naming the method. Declare the context builder on its own, or
  type its parameters: an inline one left for `createApp` to type is inferred too late for the check.
- Limits are on when the context has a `rateLimits` field, and fail closed: a binding missing from
  it throws instead of leaving the method unlimited. A context without the field limits nothing.
- The budget is per caller and per binding: `ctx.actor` (the user or the key), or `"anonymous"`.
  `` rateLimitKey: (ctx) => ctx.actor ?? `ip:${ctx.ip}` `` changes who a call counts against.
- It's spent after the permission check, so a denied call costs nothing. Calls from the app
  itself (`direct`, `internal`) never spend it.
- Over the budget: a 429 with `Retry-After`, which MCP passes on as "wait, then retry".
  `onCall` sees it as the call's `error`.
- The binding counts approximately and per Cloudflare location: it stops bursts, not exact counts.
  Quotas ("500 a day") need a Durable Object, which fits the same `Limiter` shape.
- Routes that aren't methods (sign-in, webhooks) use the same 429:
  `` const limited = await rateLimit(env.LIMIT_SIGN_IN, `ip:${ip}`, "sign-in"); if (limited) return limited ``.

### Calls between operations

The door checks; inside, operations trust each other.

- **A call that enters the app is checked:** `ctx.services.<service>.<method>()` on the
  context `app.context` returns (a loader, an action, a script), `app.handle`, `tools()` and
  MCP.
- **A call one operation makes to another is trusted:** `ctx.services.<service>.<method>()`
  inside a method body, or in any function of a service factory, skips the permission,
  `permission: "*"` included. The method the caller invoked is where access is decided; what
  it does inside is its own business.
- **Trusted calls still run** `when` (a method missing from this context is still a 404),
  input validation (it protects the body, not the caller) and `onCall`, with `internal: true`.
- **`ctx.caller` is still the caller who entered**, so `ctx.scope` keeps scoping rows by them.

```ts
const invoices = declareService((ctx) => ({
  send: method(
    { summary: "Send an invoice.", permission: "invoices:send", input: { id: z.string() } },
    // The caller needs invoices:send, not notifications:write.
    async ({ id }) => ctx.services.notifications.create({ invoiceId: id }),
  ),
}))
```

**A low-permission operation reaches a high-permission one.** If `invoices.send` calls
`notifications.create`, whoever may send an invoice creates that notification: review what
an operation calls as part of what it allows. A method that must never run for a caller
lacking its own permission, however it's reached, says so in its body:

```ts
purge: method({ summary: "Purge a workspace.", permission: "workspaces:purge" }, async () => {
  ctx.caller.require("workspaces:purge") // also when another operation calls it
  // ...
}),
```

**The context a factory receives stays inside.** Its `services` are the trusted ones, so
don't hand it out: a method that returns `ctx` or `ctx.services`, or a plain function on a
service that a route calls, runs whatever it calls as trusted. A plain service member isn't a
door; anything a caller reaches from outside is a `method()`. `app.handle`, `tools()` and
`toMcpServer()` run the checked services whichever context they're handed, so a method that
gives an agent `tools(app, ctx)` gives it only what the caller may call.

### Lazy services

A heavy service (an LLM pipeline, a big SDK) can stay out of the code your app evaluates at
startup, which on a serverless cold start is time every first request waits for:

```ts
const services = {
  notes,
  bot: lazyService(() => import("./bot.service").then((m) => m.botService)),
}
```

`lazyService` is typed as the factory it loads, so `ctx.services.bot` keeps its types. The
module loads the first time one of the service's members is called, once per process; until
then each member is reached through a stand-in that loads it and calls the real one, so call
every member with `await` (methods already are; a plain member must be an async function).
Permissions, `onCall` and the trusted/checked views work as for any service.

`registry`, `tools` and `toMcpServer` need every service's contracts, so they need lazy
services loaded: `handle` awaits `loadServices(app)` itself; anything else calls it first
(`await loadServices(app)`). Without it they throw, naming the service.

### Images

```ts
import { kitImage } from "@willyim/kit"
output: { url: z.string(), image: kitImage } // { data: base64, mediaType }
```

`/api` returns images as JSON. `tools()` pulls each one out into `images` and leaves a short
reference in the data; MCP sends them as image blocks.

## Collections

A list method is a `collection()`: one grammar for every list in every kit app, so a caller
(an agent above all) learns it once and never guesses a parameter.

```ts
import { collection } from "@willyim/kit"

export const notes = declareService((ctx) => ({
  list: collection({
    summary: "List notes, newest first.",
    permission: "notes:read",
    row: z.object({ id: z.string(), title: z.string(), createdAt: z.string(), body: z.string() }),
    fields: {
      default: ["id", "title", "createdAt"], // what a caller gets without `select`
      hidden: ["body"], // never selectable, never returned
      gate: { createdAt: () => ctx.caller.has("notes:audit") }, // only some callers see it
    },
    where: {
      q: z.string().trim().min(1).optional().describe("Words in the title, accent-insensitive."),
      tag: z.string().optional(),
    },
    sorts: {
      created: { dir: "desc", key: (r) => r.createdAt },
      title: { dir: "asc", key: (r) => r.title },
    },
    defaultSort: "created",
    limit: { default: 50, max: 200 },
    load: ({ where, sort, dir, after, limit }) =>
      notesRepo.page(ctx.scope.note(), { where, sort, dir, after, limit }),
  }),
}))
```

**The input** every collection takes, all of it optional (`list()` is the first page):

| Field    | What                                                                                    |
| -------- | --------------------------------------------------------------------------------------- |
| `where`  | The app's filters, typed by its schema. Search is a filter: a `q` with a `.describe()`. |
| `select` | Field names, or `"*"` for every field the caller may see. Omitted: `fields.default`.    |
| `sort`   | One of `sorts`. Omitted: `defaultSort`.                                                 |
| `dir`    | `"asc"` or `"desc"`. Omitted: the sort's own `dir`.                                     |
| `limit`  | Rows per page, clamped to `limit.max`. Omitted: `limit.default`.                        |
| `cursor` | From `next` (`paging: "cursor"`, the default).                                          |
| `page`   | From 1 (`paging: "page"`).                                                              |

**The output** is always one page:

```ts
{
  rows: [{ id: "n9", title: "…", createdAt: "…" }],     // picked to `select`
  query: { where: {}, select: ["id", "title", "createdAt"], sort: "created", dir: "desc", limit: 50 },
  next: { ...query, cursor: "eyJz…" },                  // null on the last page
  total: 132,                                           // page paging only
  meta: { … },                                          // when declared and `load` returned it
}
```

`query` is the input as applied: defaults filled in, `normalize` run, `limit` clamped. `next` is
the whole input for the following page: send it back unchanged. kit appends this to the
method's description, so `/llms.txt`, `/openapi.json` and MCP all teach it.

**`load`** reads one page and is the only path to the data, so the tenant and any row scope
(`ctx.scope`, assigned-to-me…) apply there, from `ctx`, never from input. It receives:

- `where`: parsed, then `normalize`d
- `sort`, `dir`, and `select` (the fields that will be returned, to skip joins nobody asked for)
- `limit`: in cursor paging, the page size **plus one**, so kit can tell there is a next page
- `after`: in cursor paging, `{ key, id }` of the last row of the previous page, or null. Return
  the rows strictly after it in `(sort key, id)` order: `(created_at, id) < ($key, $id)` for
  `desc`. kit encodes and checks the cursor; the comparison is yours, in your SQL dialect (on
  drizzle, `cursorWhere` writes it). The arguments are a union over the sorts: narrow on
  `sort` and `after.key` has that sort's key type (`string`, `number`, `[string, string]`), and
  `after.id` the id field's.
- `offset`: in page paging, the rows to skip. Return `total` too.

It returns `{ rows }`, plus `total` in page paging and, when the collection declares `meta`,
optionally `meta`. `createApp` checks all of it against `row` and `meta` at compile time, the
way it checks a method's return, so a `load` may call `ctx.services` freely.

**`meta`** is what a list carries besides its rows: a thread's header and participants next to
its messages. Declare it as a schema (or shape); `load` returns it on whichever pages it decides
(kit doesn't), and the page passes it on, typed in process and declared in the output schema
(optional), so `tools()`, MCP and `/api` keep it.

```ts
messages: collection({
  // …
  meta: { subject: z.string(), participants: z.array(z.string()) },
  load: async ({ where, after, ...page }) => {
    const rows = await readMessages(where.thread, after, page)
    if (after) return { rows }
    return { rows, meta: await threadHeader(where.thread) }
  },
}),
```

### On drizzle: `@willyim/kit/collection/drizzle`

Two helpers write the keyset part of a `load`. Both take the sort key's columns, then the id
column last: `[t.createdAt, t.id]`, or `[t.lastName, t.firstName, t.id]` for a tuple key.

```ts
cursorWhere(columns, after, dir) // SQL | undefined: the rows strictly after `after`
orderFor(columns, dir) //           SQL[]: `asc`/`desc` on every column, for .orderBy(...)
```

`cursorWhere` builds `(c1 < k1) OR (c1 = k1 AND c2 < k2) OR …` (`>` for `asc`), and
`undefined` on the first page, so it goes straight into `and(...)`. A column count that doesn't
match the key plus the id throws.

```ts
import { and, eq } from "drizzle-orm"
import { cursorWhere, orderFor } from "@willyim/kit/collection/drizzle"

load: async ({ where, sort, dir, after, limit }) => {
  const columns =
    sort === "created" ? [notes.createdAt, notes.id] : [notes.title, notes.id]
  const rows = await db
    .select()
    .from(notes)
    .where(and(eq(notes.workspaceId, ctx.tenantId), cursorWhere(columns, after, dir)))
    .orderBy(...orderFor(columns, dir))
    .limit(limit)
  return { rows }
},
```

`after.key` holds JSON values, and they go through each column's mapping: for a column that
holds a `Date` (`mode: "timestamp"`), turn the key back first,
`after && { key: new Date(after.key), id: after.id }`.

Rules:

- **`key` must survive JSON**: strings, numbers, booleans, null, or a tuple of them. Convert a
  `Date` to an ISO string; `load` gets that string back in `after.key`.
- **Every sort ends on `id`** (`id: "<field>"` to use another one). Rows that tie on the key are
  ordered by it, and the cursor carries it, so no row is skipped or repeated across pages.
- **A nullable sort column**: coalesce it in both `key` and the SQL, or use `paging: "page"`.
- **`where` must accept its own output**: `next.where` is parsed again. A transform that changes
  the type (a comma string into an array) breaks the round trip; take the array instead.
- **`normalize` must be idempotent**: it runs again on `next.where`. Use it for defaults that
  depend on other filters (`status` defaults to `open` unless there's a `q`).
- **A cursor is bound to its sort and direction**: one from another order, or a garbled one, is a
  400 on `cursor`. Selecting a hidden or unknown field is a 400 on `select`; a gated field the
  caller can't see is a 400 naming it (`"*"` leaves it out instead).
- **Rows are picked to `select` on every surface**, in process too: a hidden field never leaves
  `load`.
- **In process the rows are typed by `select`**: the `rows` of
  `ctx.services.notes.list({ select: ["title"] })` are `{ title: string }[]`, gated fields
  optional; `meta` is typed by its schema, and `next` type-checks as input again.
- **`gate` closes over `ctx`**: each check asks about the caller (`ctx.caller.has(…)`), the
  same on every surface. A field the web shows is a field MCP shows.

Not a collection (keep them plain `method()`s): counts and facets, unions of several sources,
relevance-ranked search, ranked work queues, "open the page that holds row X", lookups by id, and
reads that need the whole set to check a rule.

## Surfaces

| Surface | How                                                                | Notes                                                                                                                                                                                                                                                                                                     |
| ------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI      | `ctx.services.notes.get(...)`                                      | In process, fully typed; the output comes back as the method returned it.                                                                                                                                                                                                                                 |
| HTTP    | `app.handle(request, ctx, { basePath? })`                          | `POST /api/<service>.<method>`, `GET /openapi.json`, `GET /llms.txt` (also `?list` and `?details=`). JSON in and out, 204 for no output. `basePath` (`/apps/acme`) serves all three under a prefix, so the tenant can live in the path; the documents name it.                                                                          |
| Agents  | `tools(app, ctx)`                                                  | `{ name, title, description, inputSchema, inputZod, outputSchema, outputZod, hints, call }`. `inputZod` is always a `z.object` (a non-object input is wrapped as `{ input }`). `call` never throws: `{ ok: true, data, images }` or `{ ok: false, message, fields? }`. Write a small adapter per runtime. |
| MCP     | `toMcpServer(app, ctx, { instructions? })` from `@willyim/kit/mcp` | A `Server` from `@modelcontextprotocol/sdk` (optional peer). Bring your own transport, or serve it with `mcpHandler` (below). To mix kit tools with your own, use `toMcpTool(t)` and `toCallToolResult(t, result)`.                                                                                                                      |
| Chat    | `assistantHandler(app, { caller, model })` from `@willyim/kit/assistant` | A chat assistant over the caller's tools on the AI SDK (optional peer `ai`): writes pause for the person's approval. See [Assistant](#assistant). |
| React   | `createPermissionsHook(useData)` from `@willyim/kit/react`         | Show or hide UI by the caller's grants.                                                                                                                                                                                                                                                                   |

**Everything is filtered by the context.** `tools()`, MCP and discovery list only methods that
exist in the context (`when`) and that the caller may call. For a caller with
`kind: "anonymous"`, discovery follows `discovery.anonymous`: `"all"` (the default) lists every
method as documentation, `"none"` lists none.

**Reading `/llms.txt` in two steps.** The full `/llms.txt` documents every method's input
fields, which gets long in a big app. An agent can pick first and read only what it needs:

- `GET /llms.txt?list`: every method the caller may call, one line each (its name, `(read-only)`
  when its hints say so, and the first sentence of its summary), under its service, with no
  input fields. It opens by telling the agent how to ask for details.
- `GET /llms.txt?details=notes.get,tags`: the full entry of each method named, and of every
  method of each service named, after the usual header. A name the caller can't see answers
  exactly like one that doesn't exist (`Not found: ...`), so the answer leaks nothing.

Both follow the same filtering, `basePath` and closed-discovery rules as the full file.

**Discovery when closed.** With `anonymous: "none"`, a caller with no credentials learns why
it sees nothing and how to fix it, never a method name: `/llms.txt` and `/openapi.json`
answer 200 with the app's name, a note that methods are listed only for authenticated callers,
and `discovery.auth` (`instructions`, `keysUrl`, `oauth.resourceMetadataUrl`; OpenAPI also
gets the security schemes and `paths: {}`). `/api/*` answers 401 with
`WWW-Authenticate: Bearer` (plus `resource_metadata="…"` with OAuth) and the same
instructions, before any method is looked up: anonymous callers can't call anything.

**Wording.** `discovery.docs` sets the token placeholder (`key`), the bearer scheme's
description and the error descriptions in `/openapi.json` and `/llms.txt`. The defaults are
neutral.

**MCP details.** `tools/list` maps `title`, `description`, the input JSON Schema and hints
(`readOnlyHint`, `destructiveHint`, `idempotentHint`). It sends no `outputSchema`: a model
picks a tool by what it does, and result schemas were most of the list's bytes. `tools/call`
returns the output once, as compact JSON in a text block (`Done.` for a method with no output,
`null` for an absent optional one), and an image block per `kitImage`. Only a tool with a view
also returns `structuredContent`, the data the view is fed; an output that isn't always an
object (an array, a string, an optional or nullable object) is wrapped there as `{ result }`.
Failures are `isError` results with
the message and any invalid fields. A tool outside the caller's list, forbidden or
nonexistent, is the same `Unknown tool` error. Build one server per request or session.
Unauthenticated MCP never reaches `toMcpServer`: the transport answers 401 + `WWW-Authenticate` first.

### Serving MCP over HTTP

`mcpHandler(app, { context, oauth?, path?, instructions? })` serves the tools on a
`Request -> Response` runtime (Workers, Bun, Deno) as stateless Streamable HTTP, one server
per request. It answers its own paths and returns `null` for anything else:

```ts
import { createResourceServer } from "@willyim/kit/idp"
import { mcpHandler } from "@willyim/kit/mcp"

const mcp = mcpHandler(app, {
  // This endpoint's public URL must be registered as a resource on the IdP app.
  oauth: createResourceServer({ issuer: "https://idp.willy.im/auth", resource: "https://example.com/mcp" }),
  context: async (request, token) => {
    // token: a verified OAuth access token (an MCP client like Claude), or null
    if (token) return app.context(principalFromToken(token), null)
    const principal = await principalFromKey(request) // the same auth as /api
    if (!principal) return null // 401
    return app.context(principal, null)
  },
})

// in fetch:
const res = await mcp(request)
if (res) return res
```

- With `oauth`, the Protected Resource Metadata (RFC 9728) is served at
  `<path>/.well-known/oauth-protected-resource` (where the challenge points) and at
  `/.well-known/oauth-protected-resource<path>`, and a 401 carries the OAuth challenge, so a
  client can discover the IdP, register and sign the person in.
- A bearer JWT is verified against the IdP before `context` runs; a bad one is a 401 and is
  never retried as an API key. `token.actor` is the admin impersonating `token.sub` (the RFC 8693
  `act` claim), or null: pass it on as `` actor: { id: `user:${token.actor.sub}` } `` for the
  audit. Any other bearer (an API key) reaches `context` with
  `token: null`.
- `context` returning `null` is a 401. A context with no grants lists no tools, which looks
  healthy: check `tools/list` as a real caller once when you wire it.
- Needs `@modelcontextprotocol/sdk` >= 1.25 (the web-standard transport).

### MCP Apps

A method can show its result in a view: an HTML page an MCP Apps host (Claude, ChatGPT,
VS Code) renders in a sandboxed iframe and feeds the tool's `structuredContent`. Declare the
views on the app and point methods at them:

```ts
const app = createApp({
  name: "notes",
  auth, context, services,
  views: {
    note: {
      html: noteHtml,                  // a self-contained page, or () => string | Promise<string>
      csp: { connectDomains: ["https://api.example.com"] }, // optional; also resourceDomains, frameDomains, baseUriDomains
      prefersBorder: true,             // optional
    },
  },
})

method({
  summary: "Show a note.",
  permission: "notes:read",
  input: { id: z.string() },
  output: Note,
  ui: { view: "note", visibility: ["model", "app"] }, // visibility optional; ["app"]: only the view calls it
}, async ({ id }) => { ... })
```

- **Tools:** `tools/list` gives the tool `_meta.ui.resourceUri: "ui://<app name>/<view>"`, plus
  `_meta.ui.visibility` when set. Tools without `ui` are unchanged.
- **Resources:** with `views`, the server advertises `resources`. `resources/list` lists only the
  views of tools the caller sees; `resources/read` returns the HTML as
  `text/html;profile=mcp-app`, with `_meta.ui.csp` / `prefersBorder` when set. Any other URI,
  including a view whose tools the caller can't see, is the same `Unknown resource` error (-32002).
- **Checked:** a `ui.view` that isn't in `views` fails to type-check at `createApp`, and throws there.
- **Other runtimes:** `tools()` passes `ui: { view, resourceUri, visibility? }` through; render
  `app.config.views[view]` yourself. kit doesn't depend on `@modelcontextprotocol/ext-apps`; the
  page itself can use its `App` client to talk to the host.

### Assistant

`@willyim/kit/assistant` puts a chat assistant over the app's own tools, on the
[AI SDK](https://ai-sdk.dev) (`ai` >= 7, optional peer). The model calls exactly what the
person may call; a tool not hinted `readOnly` pauses the turn until they approve it.

```ts
import { assistantHandler } from "@willyim/kit/assistant"

const assistant = assistantHandler(app, {
  model, // any AI SDK LanguageModel (Workers AI, Anthropic, OpenAI, …), or (request) => model
  caller: async (request) => {
    const session = await sessionOf(request)
    if (!session) return null // 401
    return {
      context: app.context(session.principal, session.tenant), // what the tools run as
      store: threads(db, session.userId), // your ThreadStore
      system: ({ page, now }) => `You are the assistant in Notes. Now is ${now.toISOString()}.`,
    }
  },
  exclude: (t) => t.name.startsWith("admin_"), // optional: tools the assistant never sees
})

// in fetch (on Workers pass ctx: it keeps the isolate up until the reply is saved):
const res = await assistant(request, ctx)
if (res) return res
```

| Route                         | What                                                                   |
| ----------------------------- | ---------------------------------------------------------------------- |
| `POST <path>/chat`            | `{ threadId, message, page? }` in, an AI SDK UI message stream out     |
| `GET <path>/threads`          | `{ threads }`, the caller's, newest first                              |
| `GET <path>/threads/:id`      | `{ thread, messages }`; someone else's thread is a 404                 |

- **One message per request.** The client sends only its newest message, or the assistant
  message an approval answered (`useChat` with `prepareSendMessagesRequest` and
  `sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses`). History
  comes from the store, never from the client, and an assistant message the thread doesn't
  already have is a 400.
- **The reply is saved by the server.** It reads its own copy of the stream to the end, so a
  client that closes the tab mid-answer still gets the whole turn in its thread.
- **Approvals run server-side.** An approved tool runs on the request that carries the
  answer, in that request's context; a denied one never runs. Override the rule with
  `needsApproval: (tool) => boolean`. Declare `hints: { readOnly: true }` on read methods
  (collections have it by default), or every call will ask.
- **Results are bounded.** A failure reaches the model as `{ error, fields? }`; a result over
  `maxOutputChars` (24 000) becomes a note asking for less. `input: (tool, input) => input`
  rewrites inputs (cap a row limit, say).
- **`ThreadStore`** is yours: `open`, `thread`, `list`, `messages`, `save` (upsert by
  message id, never touching another thread's ids), already scoped to the caller. Assistant message ids are minted on the server.
  On SQLite (D1) use the one below.
- `path` (default `/assistant`), `maxSteps` (default 8), `onError(error, threadId)`.
- For another runtime, `aiTools(tools(app, ctx), options)` gives the same AI SDK tools
  without the handler.

#### Threads on D1: `@willyim/kit/assistant/drizzle`

Declare the two tables in your drizzle schema, so drizzle-kit migrates them with the rest,
and open a store per caller:

```ts
// db/schema.ts
import { assistantTables } from "@willyim/kit/assistant/drizzle"
export const { assistantThreads, assistantMessages } = assistantTables()

// in caller:
import { drizzleThreadStore } from "@willyim/kit/assistant/drizzle"
store: drizzleThreadStore(db, { assistantThreads, assistantMessages }, {
  owner: `user:${session.sub}`, // every read and write is scoped to it
  scope: projectId, // optional: what a new thread is about
}),
```

- `assistant_threads`: `id`, `owner`, `scope`, `title`, `created_at`, `updated_at`;
  `assistant_messages`: `id`, `thread_id` (cascade), `seq`, `role`, `parts` (JSON).
  Rename them with `assistantTables({ threads, messages })`.
- `list` returns the owner's newest 30 (`limit`), whatever their scope. A new thread's title is
  the first 80 characters of its first message (`title: (first) => string | null` to change).
- Works on any drizzle SQLite driver: D1, better-sqlite3, libsql.

## Files: `@willyim/kit/files`

Files for an app: the bytes in an R2 bucket, their details and what they belong to in the
app's database. An agent uploads one without typing it, from wherever the file is:

```sh
curl -T statement.xlsx "https://app.example/files/eyJvcCI6…"
```

A file is only the file. What somebody read in it is an object of the app's (an invoice, a
report) that points at the file, so the same file can be read twice or by two things.

```ts
// db/schema.ts: drizzle-kit migrates the two tables with the rest
import { pgFileTables } from "@willyim/kit/files/postgres" // or d1FileTables from .../files/d1
export const { files, fileLinks } = pgFileTables() // { schema: pgSchema("app") } to place them

// files.ts
import { createFiles } from "@willyim/kit/files"
import { pgFileStore } from "@willyim/kit/files/postgres"
export const appFiles = createFiles({
  bucket: env.FILES,
  store: pgFileStore(db, { files, fileLinks }),
  url: "https://app.example/files",
  secret: env.FILES_SECRET, // signs the links, 32 characters or more
})

// the Worker's fetch, before the app's own sign-in: the link is the permission
const res = await appFiles.handle(request)
if (res) return res
```

**`appFiles.for({ tenantId, by, sees })`** is what one caller can do. With `sees: "own"`, only the
files they uploaded exist; with `"all"`, every file of the tenant. A file outside that is a 404.

| Call                                       | What                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `uploadLink({ name, contentType?, links? })` | `{ id, url, expiresAt }`: takes one file with a `PUT`, once                              |
| `add({ name, contentType?, links?, bytes })` | Stores bytes the app already has                                                        |
| `get(id)`, `list(args)`                    | Details and links; `list` takes a collection's `load` arguments                           |
| `read(id)`                                 | `{ file, bytes }`, for the app's own code                                                 |
| `downloadLink(id)`                         | `{ url, expiresAt }`: downloads it with a `GET`, until it expires, for whoever has it     |
| `link(id, links)`, `unlink(id, links)`     | What the file belongs to: `{ type: "invoice", target: "inv_42" }`, up to 20 a call        |
| `delete(id)`                               | The file, its links and its bytes, for good                                               |

Declare your own methods over them, with your permissions. A list is a few lines:

```ts
list: collection({
  summary: "List files, newest first.",
  permission: "files:read",
  row: fileRow,
  where: fileWhere, // name, link, linked, before
  fields: { default: ["id", "name", "size", "createdAt", "links"] },
  sorts: { created: { dir: "desc", key: (r) => r.createdAt } },
  defaultSort: "created",
  limit: { default: 50, max: 200 },
  load: (args) => appFiles.for(whoIs(ctx)).list(args),
}),
```

- **Links** keep `where: { linked: false }` honest: it lists the files that belong to nothing. A
  table of yours with a `file_id` also links the file to its row, and references `files.id`
  without a cascade, so `delete` answers 409 while the file is in use. When you delete a thing, call
  `appFiles.unlinkAll(tenantId, { type, target })`. kit deletes no file on its own.
- **Check the target.** kit can't know who may see `inv_42`: check it before you link to it or
  filter by it.
- Both kinds of link last 15 minutes (`linkTtl`). Nothing is stored until the bytes arrive, so a
  link nobody used leaves nothing to clean. Whoever has the url can read the details in it: the
  file's name, and in an upload's the tenant, who asked and what it links to.
- 10 MB a file (`maxBytes`), held in memory whole. Downloads are always attachments, never a page
  of your app.
- Uploads through a link don't reach `onCall`; they log `file.stored` with the file, its tenant and who.
- `list` finds part of a `name` in any case; on D1, accented letters must match as written.
- The bytes go to the bucket before the row is written, and leave it after the row is deleted. A Worker
  stopped in between leaves an object under `files/<id>/` that nothing points at, never a file
  without its bytes.

## Principals and tenants

```ts
const auth = definePermissions({
  permissions: ["notes:read", "notes:write"],
  resources: ["thread"], // instance grants: "thread:abc"
  roles: { owner: ["notes:read", "notes:write"], viewer: ["notes:read"] },
})

// Built per request from live data: a session, a key row, the IdP.
const principal: Principal = {
  id: `user:${user.id}`, // the app's choice; also the audit identity
  grants: user.staff ? ["notes:read"] : [], // global: every tenant, and the null tenant
  memberships: rows.map((m) => ({ tenantId: m.workspaceId, grants: auth.roles[m.role] })),
}
const ctx = await app.context(principal, workspaceId)
```

`app.context(principal | null, tenantId | null, ...args)` is the only door:

- **In a tenant**, the caller holds `membership.grants ∪ principal.grants`.
- **No tenant** (`null`: person-level or install-wide methods): `principal.grants` only.
- **A tenant the principal has nothing in** (no membership, no global grants) throws a 404
  `Response` before your builder runs, so tenants don't leak.
- **`null` principal**: an anonymous caller (`kind: "anonymous"`, no grants). Never a 404.
- Your `context` builder receives `{ principal, tenantId, caller, actor }` plus your own
  arguments, and returns the rest (`db`, `scope`, `logger`…). kit sets `ctx.caller`,
  `ctx.tenantId` and `ctx.actor` (`principal.actor?.id ?? principal.id`: the impersonator when
  impersonating). Returning one of them doesn't compile.
- Tenant ids are strings: convert numeric ids with `String()` at the edge.
- **Cron and queues** are a principal: `app.context({ id: "system:cron", grants: ["*"], memberships: [] }, ws)`.
- **API keys**: one membership with the key's scopes. Refuse the key unless its owner is still
  a member and `auth.covers(ownerGrants, scopes)`: never silently shrink it.
- **Single-tenant apps**: `memberships: []`, global grants, a `null` tenant.

### Grants

`Grant` is typed from your catalog (`Register.auth`), so a typo in a literal doesn't compile:

- `"notes:read"`: that permission.
- `"notes:*"`: every permission and instance under `notes:`. Not `notesx:`.
- `"*"`: a superadmin. `has` is always true.
- `"thread:abc"`: one instance of a declared resource; `"thread:*"` for all of them. Check it in
  the method body: ``ctx.caller.has(`thread:${id}`)``. The id is one segment (no `:`, `*` or
  whitespace).

A resource may not prefix a catalog permission (`thread` and `thread:read` together throw), so
a grant always means one thing.

- **`auth.parseGrants(strings)`** → `{ grants, rejected }`: the runtime boundary for grants
  from the DB, a request or the IdP. It rejects unknown permissions, wildcards over namespaces
  the catalog doesn't have, and bad instance ids. Run it on write (membership grants, key
  scopes) and on load. `app.context` drops anything it rejects.
- **`auth.covers(held, wanted)`**: is every grant in `wanted` covered by `held`? `"*"` covers
  all; `"ns:*"` covers `"ns:x"` and `"ns:*"`; `"thread:*"` covers `"thread:abc"`. Holding every
  concrete `ns:` permission does not cover `"ns:*"`. Check it when minting a key, inviting or
  changing a role (the minter must cover what they hand out), and when using a key or a stored
  delegation (the owner must still cover it).
- **`ctx.caller.require(...grants)`** throws a 403 `Response` unless the caller covers every
  argument (AND; no arguments passes). Always run it in the **target** tenant's context:
  minting a key for `w2` checks `w2`'s grants, not the current tenant's.
- `ctx.caller.grants` are the grants as held in this tenant; `granted` expands them to the
  catalog permissions and instances, for `@willyim/kit/react`.

`auth.callerFor` and `auth.checkerFor` are the low-level pieces `app.context` uses. Grants must
come from a trusted source: never let a user hand out grants they don't cover.

`Register` is global: one kit app per TypeScript program.

### From 0.1

- `createApp` takes `auth` (your `definePermissions` result); `context` receives
  `{ principal, tenantId, caller, actor }` first and no longer returns `caller`.
- `app.context(request)` → `app.context(principal, tenantId, request)`. Delete custom `Caller`
  types and hand-built checkers; policies scope by `caller.tenantId`.
- `system` / `app.systemContext` are gone: pass a system principal holding `["*"]`.
- `auth.createChecker(role)` is gone: expand roles with `auth.roles[role]` into membership
  grants. `{ superadmin: true }` is the grant `"*"`.
- `Register` gains `auth: typeof auth`.
- Raw `isSuperadmin` checks become `permission: "*"`.

## Identity: `@willyim/kit/idp`

`@willyim/kit/idp` re-exports [`@willyim/idp`](https://github.com/wovalle/willy.im/tree/main/packages/idp-client#readme) at the version kit
pins: OIDC login with server sessions (`createIdp`, `/idp/react-router`, `/idp/drizzle`), user
API keys (`createUserKeys`), app tokens (`createAppTokens`), bearer tokens for MCP
(`createResourceServer`), `grants()`, and the management API (`createManagementApi`) to sync
the permission catalog.

A presented key validates as one of two kinds, and both become the same principal: an end-user
key (`kind: "user"`) acts as its owner, an app token (`kind: "app"`, minted with an IdP admin
key) as whoever minted it.

```ts
import { createUserKeys } from "@willyim/kit/idp"

const keys = createUserKeys({
  baseUrl: "https://idp.willy.im",
  token: env.IDP_MANAGEMENT_KEY,
  app: "notes",
})
const result = await keys.authenticate(request)
if (!result.ok) return new Response(result.reason, { status: result.status })
const { key } = result
// "*" is what an app token is for; a user key never carries it, so refuse it there.
const scopes = key.kind === "app" ? key.scopes : key.scopes.filter((s) => s !== "*")
const grants = auth.parseGrants(scopes).grants
const principal: Principal = {
  id: key.kind === "app" ? key.issuedBy : `user:${key.userId}`, // issuedBy: "adminkey:<id>"…
  grants: key.workspaceId ? [] : grants,
  memberships: key.workspaceId ? [{ tenantId: key.workspaceId, grants }] : [],
  // A delegating key sent with `On-Behalf-Of`: the person it acts for is `userId`, the key acted.
  ...(key.kind === "user" && key.actor && { actor: { id: `apikey:${key.actor.keyId}` } }),
}
const ctx = await app.context(principal, tenantId) // the request's tenant: host, path…
```

An agent acting for several people holds one delegating key (`delegate: true` at mint) and
names the person in the `On-Behalf-Of` header, as their IdP user id. `authenticate` passes it
to the IdP, which answers as that person, with the scopes the key and the person both hold, and
`actor` naming the key ([details](https://github.com/wovalle/willy.im/tree/main/packages/idp-client#agents-acting-for-people-delegating-keys)).
`ctx.actor` is then the key, and the audit records both.

A key bound to a workspace is a membership there, so any other tenant is a 404; an unbound key
holds its scopes in every tenant. An app token's default `["*"]` therefore makes its issuer a
superadmin in every tenant, or only in `workspaceId` when the token is bound to one. Never filter
`"*"` out of an app token; keep refusing it on a user key, where the IdP never issues it.

## For agents

Rules for working in a kit app:

- **Anything a route, an API client or an agent calls with input is a `method()`.** Internals
  stay plain functions in the service.
- **Never take tenant ids as input** (`workspaceId`, `userId`). The surface picks the tenant
  (hostname, path, cookie, key) and passes it to `app.context`; methods read `ctx.tenantId` and
  scope rows through `ctx.scope`.
- **Never build callers by hand.** Build a `Principal` and go through `app.context`; check
  extra grants with `ctx.caller.require(...)` in the target tenant's context.
- **Write `summary` for a model choosing between methods.** Put rules and examples in
  `description`, and describe fields with zod `.describe()`.
- **Declare in `output` only what outside callers need.** Undeclared keys are stripped at the
  edges. `z.unknown()` is a last resort.
- **A list is a [`collection()`](#collections), a get returns the record.** Never hand-roll
  `limit`/`offset`/`cursor` params on a `method()`. `fields.default` is what a caller needs to
  pick a row (id, name, status, dates, a short preview); long text, line items, prompts, bodies
  and blobs belong to the method that gets one row by id, or behind `select`. An agent pays for
  every byte a list returns, on every call.
- **Calling a collection:** start with no input (or just `where`), read `query` to see what was
  applied, and send `next` back unchanged to read on. Ask for more fields with `select`, never
  by calling a get per row.
- **Declare `hints` on every method**: `readOnly: true` on reads; `destructive` (and
  `idempotent` where true) on writes. MCP sends them as annotations and `/openapi.json` as
  `x-hints`, and clients use them to decide when to ask before acting.
- **Failures:** business rules are `fail(409, …)`, not found is `fail(404, …)`. Let kit raise
  permission and input errors.
- **`when` is for where, `permission` for who.** Don't encode a caller check in `when`.
- **A new permission goes in `definePermissions` first**, then sync the catalog to the IdP.
- **Services call each other through `ctx.services` inside method bodies**, never while the
  factory runs: the registry builds factories against an empty context, and a context builds
  each service lazily, so a factory must not depend on another one having run. Those calls
  skip the permission ([Calls between operations](#calls-between-operations)); a method that
  must hold its permission however it's reached calls `ctx.caller.require(...)` itself.
- **Superadmin-only methods** use `permission: "*"`, not an `isSuperadmin` check.
- **Grants from outside** (DB, request, IdP) go through `auth.parseGrants`; anything handed
  out (keys, invites, roles) must be `auth.covers`ed by the one handing it out.
- **Tests:** build a context from a fake principal
  (`app.context({ id: "user:t", grants: [], memberships: [{ tenantId: "w1", grants: [...] }] }, "w1")`)
  and call `ctx.services` directly. In process the output isn't checked, so test an output
  contract through `tools()` or `app.handle`. Snapshot `/openapi.json` per caller to catch accidental exposure.

## Logging: `@willyim/kit/log`

One JSON line per event on stdout, on Bun, Node and Workers. Built on
[LogTape](https://logtape.org) (zero dependencies).

```ts
import { configureLog, getLogger, withLogContext } from "@willyim/kit/log"

configureLog({ app: "bender", level: env.LOG_LEVEL }) // once, at startup

const log = getLogger("chat")
log.info("turn.done", { thread, ms: Math.round(performance.now() - t0), tokens: usage.total })
log.error("turn.failed", { thread, error })
```

```json
{
  "ts": "2026-10-05T04:22:12.419Z",
  "level": "info",
  "app": "bender",
  "scope": "chat",
  "msg": "turn.done",
  "thread": "t1",
  "ms": 812,
  "tokens": 5120
}
```

- **Shape:** `{ ts, level, app, scope, msg, ...fields }`. Fields never overwrite the first five
  keys. A line is never split: a multi-line object in the logs is a bug.
- **Levels:** `debug`, `info`, `warn`, `error`. `LOG_LEVEL` (or `level`) sets the lowest one
  written; the default is `info`.
- **Format:** JSON, or one coloured line when `NODE_ENV` is set and isn't `production`.
  `LOG_FORMAT=json|pretty` overrides it. Workers always get JSON.
- **Errors** become `{ message, stack, cause }` (plus `name` when it isn't `Error`, and any own
  fields such as `code`); a thrown `Response` becomes `{ status }`. Pass an error as a field
  (`{ error }`) or as an argument (`log.error("x.failed", err)`).
- **Redaction, always on:** a key matching `token|secret|password|authorization|cookie|apikey`
  is `[REDACTED]` at any depth (numbers and booleans are kept, so `inputTokens: 1200` stays),
  and `wat_…` and `Bearer …` values are redacted inside any string, the message included.
- **Correlation:** `log.with({ thread, session })` returns a logger whose lines carry those
  fields. `withLogContext({ request: id }, () => handle(req))` adds them to every line logged
  inside, across awaits, from any logger; it needs `AsyncLocalStorage` (Bun, Node, Workers with
  `nodejs_compat`) and otherwise just runs the callback. Use `thread`, `session`, `run`,
  `request` as the field names.
- **`ILogger`:** every logger has `debug/info/log/warn/error(message, ...args)`, the shape apps
  pass around. Plain objects in `args` merge into the fields, an `Error` becomes `error`,
  anything else goes to `args`. `nullLogger` drops everything, for tests.
- **No files, no rotation.** kit writes stdout (`console.log`) and nothing else. Keeping and
  rotating logs is the platform's job: journald or docker's log driver on a server, Workers
  Logs on Cloudflare. Don't add a file sink.
- **Without `configureLog`**, the first line configures the defaults, with `createApp`'s `name`
  as `app`.

### Calls are logged by default

An app that passes no `onCall` to `createApp` gets one `call` line per method call, scope `kit`:

```json
{
  "ts": "…",
  "level": "info",
  "app": "notes",
  "scope": "kit",
  "msg": "call",
  "call": "notes.get",
  "surface": "api",
  "actor": "user:u1",
  "ok": true,
  "ms": 3
}
```

`surface` is `api` (`app.handle`), `tools` (`tools()` and MCP), `direct` (`ctx.services` in a
loader or a script) or `internal` (one operation calling another). Calls that entered the app
are `info`, internal ones `debug`; a 4xx is `warn` and anything else that failed is `error`,
with the `error`. Pass your own `onCall` and it replaces this one; log from it with
`getLogger` to keep the format. kit logs its own failures (a `when` or `onCall` that threw, a
tool's internal error) at `error`, scope `kit`.

### For agents: what to log

- **Name events `scope` + dotted `event`:** `getLogger("chat").info("turn.done")`,
  `getLogger("session").info("session.state", { from, to })`. The message is a fixed name, never
  a sentence with values in it; values go in fields, so lines can be filtered by `msg`.
- **Log** state transitions (`session.state`, `job.started`, `job.done`), every call to the
  outside world with its `ms` and outcome (`github.fetch`, `llm.call`), and every failure with
  its `error`.
- **Don't log** per-poll heartbeats or loop ticks at `info` (`debug`, or nothing), request or
  response bodies, prompts, secrets (redaction is a net, not a licence) or the same failure at
  every layer it passes through: log it once where it's handled.
- **Levels:** `debug` for noise you want only while debugging, `info` for events a person reads
  later, `warn` for something wrong that recovered (a retry, a 4xx), `error` for a failure that
  needs a look.
- **Carry correlation ids:** `log.with({ thread, session })` once per unit of work, or
  `withLogContext` around it, instead of repeating them on every line.
- **Never `console.log`** in an app on kit: use a scoped logger.

### Reading prod logs with `jq`

`docker logs app 2>&1`, `journalctl -u app -o cat` or a Workers Logs export, piped into one of these.
`-R` with `fromjson?` skips lines that aren't JSON (a crash, a dependency printing).

```sh
jq -cR 'fromjson? | select(.level == "error" or .level == "warn")'                  # problems
jq -cR 'fromjson? | select(.scope == "chat")'                                        # one part of the app
jq -cR 'fromjson? | select(.thread == "123" or .session == "s-47")'                  # one thread or session
jq -cR 'fromjson? | select(.msg == "call" and .ok == false) | {ts, call, error: (.error.message // .error.status)}'
jq -cRn '[inputs | fromjson? | select(.ms != null)] | sort_by(-.ms) | .[:20][] | {ms, scope, msg, call}'  # slowest
jq -rR 'fromjson? | select(.error.stack) | "\(.ts) \(.scope) \(.msg): \(.error.message)\n\(.error.stack)"'  # stacks
```

## Audit: `@willyim/kit/audit`

Audit logging for Drizzle (formerly `@willyim/drizzle-audit`, same API). Needs `drizzle-orm >= 1`
(optional peer; kit's root entry never imports it). Postgres records changes with triggers; D1 and
SQLite use triggers or the `withAudit` wrapper. Full reference (schemas, diffs, CLI, every
export): [AUDIT.md](AUDIT.md).

| Entry                           | What                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `@willyim/kit/audit/postgres`   | `pgAuditLogTable`, `createAuditInstallSql`, `createAttachAuditTriggersSql`, `withAuditedTransaction`       |
| `@willyim/kit/audit/d1`         | `d1AuditLogTable`, `createD1AuditInstallSql`, `createAttachD1AuditTriggersSql`, `withD1AuditedTransaction` |
| `@willyim/kit/audit/d1-runtime` | `withAudit(db, auditTable, { userId, actorId?, context? })`: audited `insert` / `update` / `delete`, plus `record`; `auditCalls`: an `onCall` that audits every write call |
| `@willyim/kit/audit/context`    | `runWithAuditContext` / `ensureAuditedTx`: ambient actor over `AsyncLocalStorage` (Postgres)               |
| `@willyim/kit/audit/events`     | `defineAuditEvents`: typed catalog for custom events in `audit_events`                                     |
| `@willyim/kit/audit`            | all of the above plus `computeDiff`                                                                        |

Trigger targets take `ignoreColumns` or `onlyColumns` to skip noise UPDATEs (heartbeats,
counters). See [AUDIT.md](AUDIT.md#update-filters).

Custom events (`member.invite`, `api_key.revoke`) go to their own `audit_events` table: a
zod-validated catalog, `recordAuditEvent` / `recordEvent` (Postgres) and `withAuditEvents` (D1) to
write, `listAuditEvents` / `listD1AuditEvents` to filter by name, family, subject, actor, context
and time. See [AUDIT.md](AUDIT.md#custom-events).

### Auditing calls

One line gives an app an audit trail of every change, without touching its writes: `auditCalls`
is an `onCall` that records each successful call that entered the app (not `internal`) and
isn't hinted `readOnly`, as one row in `audit_events`. It runs `logCall` first, so the `call`
log line stays.

```ts
import { d1AuditEventsTable } from "@willyim/kit/audit/d1"
import { auditCalls } from "@willyim/kit/audit/d1-runtime"

export const auditEvents = d1AuditEventsTable({ contextColumns: [{ column: "workspace_id" }] })

createApp({
  // ...
  onCall: auditCalls({ db: (ctx) => ctx.db, table: auditEvents, context: (ctx) => ({ workspace_id: ctx.tenantId }) }),
})
```

| column         | value                                                                          |
| -------------- | ------------------------------------------------------------------------------ |
| `name`         | `"<service>.<method>"`                                                         |
| `user_id`      | `principal.id`: who it was done for                                            |
| `actor_id`     | `principal.actor.id` when someone else really acted (an agent's key, an admin) |
| `subject_*`    | `<service>` and the output's `id`, when it has one                             |
| `data`         | `{ input, surface }`; an input over 8192 characters of JSON is cut (`maxInput`) |
| context columns | from `context(ctx)`                                                           |

The input is stored as given, so keep secrets out of write inputs (a token being validated
goes through a `readOnly` method, which is never recorded). A failed insert logs
`audit.call_failed` and never fails the call. `next` replaces `logCall` with another `onCall`.

The table is `d1AuditEventsTable` (Postgres: none yet). Export it from your drizzle schema and
`drizzle-kit generate` writes the migration, or add `createD1AuditEventsInstallSql({ contextColumns })`
to one by hand:

```sql
CREATE TABLE IF NOT EXISTS "audit_events" (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  subject_type TEXT,
  subject_id TEXT,
  user_id TEXT,
  "actor_id" TEXT,
  "workspace_id" TEXT,
  data TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- plus indexes on name, (subject_type, subject_id), user_id, workspace_id, created_at
```

Read it back with `listD1AuditEvents(db, auditEvents, { name: "expenses.*", userId, actorId })`.

### Row changes

Every audit table has `user_id`, who a change was done for (`principal.id`), and `actor_id`, who
really made it when that's someone else (`principal.actor?.id`: an impersonating admin, an
agent's delegating key), null otherwise. Kit hands your `context` builder `principal`,
`actor` and `tenantId`. Kit itself does no row auditing; you attach it with one of two patterns.

D1 / SQLite: bind `withAudit` once in `context`. Every service and nested `ctx.services` call
shares that `ctx.db`, so every write carries the right actor. Writes through a db handle outside
`ctx.db` are not audited.

```ts
import { d1AuditLogTable } from "@willyim/kit/audit/d1"
import { withAudit } from "@willyim/kit/audit/d1-runtime"

const auditLogs = d1AuditLogTable({ contextColumns: [{ column: "workspace_id" }] })

const app = createApp({
  // ...
  context: ({ principal, tenantId }) => ({
    db: withAudit(drizzle(env.DB), auditLogs, {
      userId: principal?.id ?? null,
      actorId: principal?.actor?.id,
      context: { workspace_id: tenantId ?? "" }, // empty values leave the column NULL
    }),
  }),
})

// in a method: await ctx.db.insert(notes, { id, body }); ctx.db.db is the raw, unaudited handle
```

Postgres (triggers read the actor from transaction settings, so there is no wrapper). Set the
ambient actor once at the surface (request, agent turn, cron run) with `runWithAuditContext`;
services write through `ensureAuditedTx`, which opens one audited transaction lazily on the first
write and reuses it for nested writes. Reads never open one. A write outside a context throws.

```ts
import { ensureAuditedTx, runWithAuditContext } from "@willyim/kit/audit/context"

// at the surface, once ctx is built. `actorId` fills user_id; the triggers read actor_id from context.
const principal = ctx.caller.principal
return runWithAuditContext(
  {
    actorId: principal?.id ?? "anonymous",
    context: { workspace_id: ctx.tenantId ?? "", actor_id: principal?.actor?.id ?? "" },
  },
  () => app.handle(request, ctx),
)

// in a method
await ensureAuditedTx(ctx.db, (tx) => tx.insert(notes).values({ id, body }))
```

`runWithAuditContext` also takes a thunk, resolved only on the first write. The explicit
`withAuditedTransaction(db, actorId, fn, { context })` and `setAuditContext` from
`@willyim/kit/audit/postgres` still work without `AsyncLocalStorage` (Workers need
`nodejs_compat` for `/audit/context`).

Row auditing never sees method input. `auditCalls` records it for writes; use `onCall` for logs,
metrics and tracing.

Migrations: `kit-audit generate --config audit.config.ts` runs `drizzle-kit generate` (optional
peer) and appends the audit SQL from your config (`createAuditSql()` or `createWebAuditSql()`) to
the new migration only when it changed. Flags: `--drizzle-config`, `--migrations-dir`, `--cwd`;
anything else (or after `--`) goes to drizzle-kit.

## Packages and versions

Install only `@willyim/kit`:

| Entry                                                                                 | What                                                                               |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `@willyim/kit`                                                                        | methods, services, the registry, discovery, HTTP, `tools()`, permissions, policies |
| `@willyim/kit/collection/drizzle`                                                     | `cursorWhere`, `orderFor`: keyset paging for a collection (peer: `drizzle-orm`)    |
| `@willyim/kit/mcp`                                                                    | `toMcpServer`, `mcpHandler` (peer: `@modelcontextprotocol/sdk`)                    |
| `@willyim/kit/assistant`                                                              | `assistantHandler`, `aiTools`: a chat assistant over the tools (peer: `ai`)        |
| `@willyim/kit/assistant/drizzle`                                                      | `assistantTables`, `drizzleThreadStore`: assistant threads on D1/SQLite             |
| `@willyim/kit/files` (`/postgres`, `/d1`)                                             | `createFiles`, and its tables and store on drizzle (peer: `drizzle-orm`)           |
| `@willyim/kit/react`                                                                  | `createPermissionsHook`                                                            |
| `@willyim/kit/log`                                                                    | `configureLog`, `getLogger`, `withLogContext`: JSON logs on LogTape                |
| `@willyim/kit/idp` (`/drizzle`, `/react-router`, `/schemas`)                          | `@willyim/idp`                                                                     |
| `@willyim/kit/audit` (`/context`, `/d1`, `/d1-runtime`, `/postgres`), bin `kit-audit` | Drizzle audit logging (peers: `drizzle-orm`, `drizzle-kit` for the CLI)            |

kit pins `@willyim/idp` to an exact version, and changesets releases kit whenever idp
releases. `@willyim/rbac` is deprecated; its last release re-exports kit.
`@willyim/drizzle-audit` is deprecated: use `@willyim/kit/audit`.

## License

MIT
