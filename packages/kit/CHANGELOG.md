# @willyim/kit

## 0.22.1

### Patch Changes

- Updated dependencies [d96ae34]
  - @willyim/idp@2.3.0

## 0.22.0

### Minor Changes

- 68624ea: Files: `@willyim/kit/files` stores files in an R2 bucket and their details, and what each one belongs to, in the app's database (`/files/postgres`, `/files/d1`). Agents upload with `curl` on a link that works once.

## 0.21.1

### Patch Changes

- Updated dependencies [af0d3a1]
- Updated dependencies [834402b]
  - @willyim/idp@2.2.0

## 0.21.0

### Minor Changes

- d02efc0: `collection()` takes `ui`, like `method()`: a collection can render its page in one of the app's `views`, so its MCP tool carries `_meta.ui` and returns the page as `structuredContent`.
- 5d63276: `/llms.txt` can be read in two steps: `?list` gives one line per method the caller may call (name, read-only mark, first sentence of its summary), and `?details=<method>,<service>` gives the full entry of only the methods and services named. A name the caller can't see answers like a missing one. The full file no longer prints a description that repeats the summary.

## 0.20.0

### Minor Changes

- 73c9059: `@willyim/kit/assistant/drizzle`: `assistantTables()` declares the assistant's threads and messages tables for an app's drizzle schema (SQLite / D1), and `drizzleThreadStore(db, tables, { owner, scope? })` is a `ThreadStore` over them, scoped to one owner. Apps no longer write their own store.

## 0.19.0

### Minor Changes

- 18d3127: The audit records who acted for whom. Every audit table (`audit_logs`, `audit_events`; D1 and Postgres) has a nullable `actor_id` next to `user_id`: `user_id` is who it was done for (`principal.id`), `actor_id` who really acted when that's someone else (`principal.actor?.id`: an impersonator, an agent's delegating key). `withAudit` / `withAuditEvents` take `actorId`; the triggers read it from context (`actor_id` in `_audit_context`, the `app.actor_id` GUC); `AuditEventRow` has `actorId` and the event filters take it. **Existing D1/SQLite audit tables need the new column before upgrading**: `ALTER TABLE audit_logs ADD COLUMN actor_id TEXT` (and on `audit_events`), or let drizzle-kit generate it from the table helper; until then `withAudit`, `withAuditEvents` and re-attached triggers fail on every write. On Postgres the install SQL (`createAuditInstallSql`, `createAuditEventsInstallSql`) now adds the column to an existing table itself (`ADD COLUMN IF NOT EXISTS`), so re-running it with the regenerated trigger is enough.

  `auditCalls({ db, table, context })` in `@willyim/kit/audit/d1-runtime`: an `onCall` that records one `audit_events` row per successful, non-`readOnly` call from outside the app (name `<service>.<method>`, `user_id`, `actor_id`, the output's `id` as subject, `{ input, surface }` as data, the context columns), after the `call` log line; a failed insert is logged, never thrown. `CallEvent` carries the method's `hints` and, on success, its `output`. `logCall`, kit's default `onCall`, is exported to compose with.

### Patch Changes

- Updated dependencies [18d3127]
- Updated dependencies [18d3127]
  - @willyim/idp@2.1.0

## 0.18.0

### Minor Changes

- f5ece7a: `@willyim/kit/assistant`: a chat assistant over the app's own tools on the AI SDK (`ai` >= 7, optional peer). `assistantHandler(app, { caller, model })` serves one chat turn as a UI message stream plus the caller's thread history; tools not hinted `readOnly` pause for the person's approval and run server-side on the request that carries it. `aiTools()` gives the same tools to any AI SDK runtime. Threads live in a `ThreadStore` the app provides.

## 0.17.0

### Minor Changes

- cb859d3: `mcpHandler(app, { context, oauth? })` in `@willyim/kit/mcp` serves an app's tools over stateless Streamable HTTP on any `Request -> Response` runtime. With `oauth` (a `createResourceServer`), it serves the RFC 9728 metadata, answers 401 with the OAuth challenge and verifies bearer JWTs, so MCP clients that sign in through the IdP work without app code. Other bearers (API keys) reach `context` as they are. The `@modelcontextprotocol/sdk` peer is now `^1.25.0`.

## 0.16.0

### Minor Changes

- b2dfe1d: Rate limits take the request's bindings from the context: the context builder returns them in `rateLimits`, like any other dependency, instead of `createApp({ rateLimits })` holding a module-level object. Apps and tests no longer import `cloudflare:workers` for it, and each request spends its own bindings. Limits are on when the context has the field, and a binding missing from it throws. `createApp`'s `rateLimits` is removed; `rateLimitKey` stays.

## 0.15.0

### Minor Changes

- 513b71b: Rate limits for calls from outside (`/api`, tools, MCP), on Cloudflare's Workers Rate Limiting binding. `createApp({ rateLimits: env })` makes every such call spend `KIT_LIMIT` per caller; a method spends another binding with `rateLimit: "LIMIT_SEND"`, or none with `rateLimit: false`. Binding names are checked at compile time. Over the budget a call gets a 429 with `Retry-After`. `rateLimit(limiter, key)` gives the same 429 to routes that aren't methods. Opt-in: apps without `rateLimits` don't change.

## 0.14.0

### Minor Changes

- d04c129: `collection()`: page `meta`, per-sort cursor types and drizzle helpers.

  - A collection may declare `meta` (a zod schema or shape). `load` may return `{ rows, meta }`, on whichever pages it chooses. The page then includes `meta`, typed by the schema in process and declared, optional, in the output schema, so `/api`, `tools()` and MCP pass it on. `createApp` checks the returned `meta` against the schema at compile time, as it does rows. A `load` that returns `meta` when the collection declares none is a compile error.
  - `load`'s arguments are now a union over the sorts. Narrowing on `sort` types `after.key` as that sort's key (`number`, `string`, `[string, string]`…), and `after.id` has the type of the id field. A `key` that returns `[a, b]` is typed as a tuple.
  - New `@willyim/kit/collection/drizzle` subpath. `cursorWhere(columns, after, dir)` builds the "strictly after this row" keyset predicate (`undefined` on the first page), and `orderFor(columns, dir)` builds the matching `orderBy`. Pass the sort key's columns with the id column last.
  - The mismatch error at `createApp` now reads "loads rows or meta its schemas reject".
  - Exported types changed. `LoadArgs<W, S, F>` is now `LoadArgs<W, F, Keys, Id>`, where `Keys` maps each sort name to its key type. `Collection` takes a `Meta` parameter before `L`. `After<K, Id>` is generic, and `SortKey` includes `readonly []`. Code that names these types needs updating.

## 0.13.0

### Minor Changes

- fc9f281: `collection()`: a list method with one grammar for every kit app. It takes `where` (the app's typed filters, search included as a `q`), `select` (field names or `"*"`), `sort`/`dir`, `limit` (clamped), and `cursor` or `page`, all optional, and returns `{ rows, query, next, total? }`: `query` is the input as applied (defaults, `normalize`, the clamp) and `next` the whole input for the following page, which a caller sends back unchanged. kit generates the input and output schemas, appends how paging works to the description so MCP, `/llms.txt` and `/openapi.json` teach it, encodes an opaque keyset cursor bound to its sort and direction, and picks rows to the selection on every surface. Fields can be hidden (never returned) or gated per caller. In process, rows are typed by `select`. The app writes `load`, which applies the tenant and row scope and the `(key, id)` comparison in its own SQL. README → Collections documents it, and "For agents" now says every list is a collection.

  At run time, an object input whose fields are all optional may now be omitted in process (it parses as `{}`), as it already could over `/api` and MCP. A plain method's types still ask for the argument; a collection types its input as optional.

## 0.12.0

### Minor Changes

- 15d40fc: The audit table factories (`pgAuditLogTable`, `pgAuditEventsTable`, `d1AuditLogTable`, `d1AuditEventsTable`, `d1AuditContextTable`) now declare their return types from drizzle's builder types, so the published declarations no longer freeze the column configs computed by kit's own drizzle. The app's drizzle builds the table type, which makes `db.select().from(auditLogs)` typecheck on drizzle-orm 1.0.0-rc.6 again (it failed with TS2345) while still working on rc.4. The column and table types are exported as `PgAuditLogColumns`/`PgAuditLogTable`, `PgAuditEventsColumns`/`PgAuditEventsTable`, `D1AuditLogColumns`/`D1AuditLogTable`, `D1AuditEventsColumns`/`D1AuditEventsTable` and `D1AuditContextColumns`/`D1AuditContextTable`. Checked against drizzle-orm 1.0.0-rc.4 and 1.0.0-rc.6.

### Patch Changes

- b79e50a: Fix an open redirect in `safeNext`: it rejected `//host` but let `/\host`, `/%5Chost` and `/%09/host` through, which browsers follow off-site after sign-in. It now accepts only same-origin absolute paths — a single leading `/` not followed by `/` or `\`, no backslash, control character or whitespace in the raw or percent-decoded value, and resolving to the same origin — and `completeLogin` re-checks the `next` it reads back from the state cookie. Paths with encoded whitespace (`/search?q=a%20b`) or malformed percent-encoding now fall back to the default redirect. kit picks up the fixed idp.
- Updated dependencies [b79e50a]
  - @willyim/idp@2.0.2

## 0.11.0

### Minor Changes

- 899280c: MCP sends less. `tools/list` no longer carries `outputSchema` (it was most of the list's bytes, paid by every session). `tools/call` returns the output once, as compact JSON in a text block, instead of `structuredContent` plus the same JSON as text; only a tool with a view still returns `structuredContent`, the data its view is fed. An absent optional output is `null`. Generated JSON Schemas drop `z.int()`'s safe-integer bounds (`type: integer` already says it), in `/openapi.json` too.
- 9f9ba70: `/openapi.json` carries a method's `hints` as `x-hints` (`readOnly`, `destructive`, `idempotent`), the same ones MCP sends as annotations, so a client reaching methods over HTTP (bender's `describe`/`call`) knows which change nothing and which may delete or overwrite. README "For agents" gains two rules: a list returns rows and a get returns the record, and every method declares `hints`.

## 0.10.0

### Minor Changes

- a9021ef: `lazyService(() => import("./x.service").then((m) => m.xService))`: a service whose module loads on first use, so a heavy service stays out of the code an app evaluates at startup. Typed as the factory it loads. `loadServices(app)` loads every lazy service; `handle` calls it itself, while `registry`, `tools` and `toMcpServer` throw until it has run.

## 0.9.0

### Minor Changes

- 5c9ad8c: `createApp` no longer builds the registry. Building it runs every service factory (and every method's schemas) against an empty context, which each cold start paid for although only the adapters and discovery read it. The registry is now built on first use, and the view check moved into `registry()` with the tool-name and empty-context checks. Call `registry(app)` in a test to keep those failing in CI instead of on the first request that needs the registry.

## 0.8.0

### Minor Changes

- 54aa038: Audit: custom events get their own `audit_events` table (Postgres and D1) with a dotted name, subject, actor, context columns and a JSON payload. `defineAuditEvents` (`@willyim/kit/audit/events`) builds a zod-validated catalog; `recordAuditEvent` (Postgres, atomic with `withAuditedTransaction`), `recordEvent` (`audit/context`) and `withAuditEvents` (D1) record through it; `listAuditEvents` / `listD1AuditEvents` filter by name or family (`"api_key.*"`), subject, actor, context, time window and cursor. Install the table with `createAuditEventsInstallSql` / `createD1AuditEventsInstallSql`; Drizzle tables are `pgAuditEventsTable` / `d1AuditEventsTable`.
- 3eeab02: Audit: per-table `ignoreColumns` / `onlyColumns` UPDATE filters for Postgres and D1 triggers. UPDATEs that change only ignored columns write no audit row; logged rows keep the full snapshot. Postgres now attaches two triggers per table (`<table>_audit` for INSERT/DELETE, `<table>_audit_update` for UPDATE) and puts the filter in the UPDATE trigger's `WHEN` clause; D1 adds a `WHEN` clause to its UPDATE trigger (`ignoreColumns` needs the `WithColumns` variant).

### Patch Changes

- d7d97d9: Link the npm pages to the new project sites, willy.im/kit and willy.im/idp.
- Updated dependencies [d7d97d9]
  - @willyim/idp@2.0.1

## 0.7.0

### Minor Changes

- baca78d: MCP Apps: `createApp({ views })` declares HTML views and a contract's `ui: { view, visibility? }` renders a method's result in one. `toMcpTool` emits `_meta.ui.resourceUri` (`ui://<app>/<view>`) and `visibility`; `toMcpServer` serves the caller's views through `resources/list` and `resources/read` as `text/html;profile=mcp-app`; `KitTool.ui` passes the view through to other runtimes. An unknown view fails at `createApp`, in types and at run time.
- 0e51f09: Add `@willyim/kit/log`: structured JSON logs on LogTape for Bun, Node and Workers (`configureLog`, `getLogger`, `withLogContext`), with `LOG_LEVEL`, redaction and error serialization. An app without `onCall` now logs one `call` line per method call, and `CallEvent` gains `surface` (`api`, `tools`, `direct`, `internal`).

## 0.6.1

### Patch Changes

- Updated dependencies [bb4c6f4]
  - @willyim/idp@2.0.0

## 0.6.0

### Minor Changes

- 1c322f5: `fail()` takes 422 (the input parses but names something that doesn't exist, such as an unknown scope) and 502 (a service the method depends on failed).
- 1c322f5: `app.handle(request, ctx, { basePath })` serves `/api/<service>.<method>`, `/openapi.json` and `/llms.txt` under a prefix (`/apps/acme/api/...`), so a tenant can live in the path; the OpenAPI server URL and `llms.txt` name the prefix, and a path outside it is `null`.

### Patch Changes

- 1c322f5: Exports `App`, `Method` and `KitFields`, the types an app's `createApp` and `declareService` results refer to, so a TypeScript project that emits declarations (`composite`) can name them.
- Updated dependencies [1c322f5]
  - @willyim/idp@1.0.0

## 0.5.2

### Patch Changes

- 07fa409: `@willyim/kit/audit/context`: `runWithAuditContext` releases its lazy actor resolver once `fn` settles. On workerd the AsyncLocalStorage store stays reachable from native code after a request ends, so a resolver closing over the request (db client, sockets, auth) kept the whole request alive. An actor already resolved stays available to work that outlives `fn` (a `waitUntil` write); a write that would still need to resolve one now fails with "audit actor unavailable: the scope has ended".
- 361e9c6: A context binds each method the first time it's read, not every method of a service up front, and builds a contract's schemas once for every context. Same behaviour, far less memory and CPU per request.

## 0.5.1

### Patch Changes

- Updated dependencies [01d9a27]
- Updated dependencies [7d335b2]
  - @willyim/idp@0.8.0

## 0.5.0

### Minor Changes

- e4b02ee: The door checks; inside, operations trust each other:

  - A call that enters the app is checked as before: `ctx.services.<service>.<method>(...)` on the context `app.context` returns, `app.handle` (`/api`), `tools()` and MCP.
  - A call one operation makes to another, through the `ctx.services` a service factory closes over (inside a method body or any function of the factory), no longer checks the method's permission, `permission: "*"` included. The method the caller invoked is where access is decided. Such a call still runs `when` (a hidden method is still a 404) and input validation (a 400), and `ctx.caller` is still the caller who entered.
  - `onCall` events carry `internal`: `true` for a call between operations, `false` for one that entered the app. `event.ctx` is the context `app.context` returned in both cases.
  - A factory's `ctx` is a copy of that context whose `services` bind the same methods as trusted; the factory still runs once per context, lazily, and `Object.keys(ctx.services)` lists every service in both. `app.handle`, `tools()` and `toMcpServer()` run the checked services whichever of the two they're handed.

  Upgrading: a method that must hold its permission however it's reached calls `ctx.caller.require(...)` in its body. A second, all-powerful context opened only to make internal calls can go.

## 0.4.0

### Minor Changes

- 662ebee: `@willyim/kit/audit` on D1/SQLite:

  - Fix: `d1AuditLogTable` declared `created_at`'s default as the string `"(datetime('now'))"`, so drizzle-kit emitted `DEFAULT '(datetime(''now''))'` and rows got that literal text instead of a timestamp. It's an SQL default now; regenerate your migrations (drizzle-kit rebuilds `audit_logs`) to fix existing tables.
  - `d1AuditLogTable` declares an index per context column (unless `index: false`), matching the install SQL.
  - `withAudit(...).record({ table, operation, rowId?, oldData?, newData? })` logs an event the wrapper didn't make itself: a write through another library, or an action with no row change.
  - `withAudit`'s `userId` may be `null` for callers that aren't users.

## 0.3.0

### Minor Changes

- 73d1a58: Output validation runs only at the edges, and services build lazily:
  - `/api` (`app.handle`), `tools()` and MCP validate a method's return against its `output` and strip it to the contract, as before. An in-process call (`ctx.services.<service>.<method>(...)`) no longer parses the output: it returns the method's value as is and doesn't throw when the value doesn't match, so `onCall` reports such a call as `ok: true`. `when`, the permission and input validation still run on every call, and the compile-time output check is unchanged.
  - `app.context(...)` no longer runs every service factory. `ctx.services.<name>` builds its service the first time it's read and keeps it for that context; `Object.keys(ctx.services)` still lists every service. A factory that reads its own service while it builds throws, naming it. `createApp` still fails fast on a bad declaration.

## 0.2.0

### Minor Changes

- 19ef601: Adds `@willyim/kit/audit` (`/context`, `/d1`, `/d1-runtime`, `/postgres`) and the `kit-audit` CLI: the Drizzle audit logging from `@willyim/drizzle-audit`, same API. `drizzle-orm` and `drizzle-kit` are optional peers.
- 19ef601: Multi-tenancy is first-class. Breaking:
  - `createApp` takes `auth` (your `definePermissions` result). `app.context(principal, tenantId, ...args)` is the only way to build a context: kit resolves `ctx.caller` from a `Principal` (`{ id, grants, memberships: [{ tenantId, grants }], actor? }`) and adds `ctx.tenantId` and `ctx.actor`. In a tenant the caller holds membership ∪ global grants, with no tenant only global ones; a tenant the principal has nothing in is a 404. A `null` principal is anonymous.
  - The `context` builder receives `{ principal, tenantId, caller, actor }` before your own arguments and must not return `caller`, `tenantId` or `actor`. `Register` gains `auth: typeof auth`.
  - Removed: `system` / `app.systemContext` (use a principal holding `["*"]`), `auth.createChecker` and `CheckerOptions` (expand roles with `auth.roles[role]`).
  - `caller.require(...grants)` takes any grant (wildcards, instances) and ANDs them, via the new `auth.covers(held, wanted)`. New `auth.parseGrants(strings)` validates grants from outside. `permission: "*"` marks superadmin-only methods.
  - New types: `Grant` and `Principal` (typed from the registered catalog), `Caller`, `ContextInput`, `Access`, `Resource`.

  Migrating: build a `Principal` per request, pick the tenant at the surface and call `app.context(principal, tenantId)`; delete custom caller types; scope policies by `caller.tenantId`; replace `systemContext` with a system principal and raw superadmin checks with `permission: "*"`.

  `@willyim/rbac` no longer re-exports `CheckerOptions`.

## 0.1.0

### Minor Changes

- 07352da: First release of `@willyim/kit`: typed methods with contracts (`summary`, `description`, `permission`, `input`, `output`, `when`, `hints`, `name`), served to the UI, an HTTP API with OpenAPI and `llms.txt`, MCP (`@willyim/kit/mcp`) and any agent runtime (`tools(app, ctx)`), with an `onCall` hook, `kitImage` outputs and `discovery: { anonymous: "all" | "none", auth? }` (closed discovery tells unauthenticated callers how to log in). It absorbs `@willyim/rbac` (now with `"*"` superadmin and instance grants for declared `resources`) and re-exports `@willyim/idp` as `@willyim/kit/idp`.

  `@willyim/rbac` is deprecated: this release only re-exports `@willyim/kit`.
