# @willyim/idp

Login for apps that don't own identity.

Website: [willy.im/idp](https://willy.im/idp)

The [willy.im IdP](https://idp.willy.im) is the single source of truth for who
someone is and what they may do. An app installing this package runs no auth
framework: it owns one session table, which is a _handle_ to IdP truth rather
than a record of it. No user table, no account table, no `ADMIN_EMAILS` list.

`zod` is the one runtime dependency: every payload the IdP sends — discovery,
tokens, claims, management API responses — is parsed against a schema rather
than cast, so a malformed response is an `IdpError` naming the field instead of
a `TypeError` several frames later. Otherwise it is `fetch`, WebCrypto and
`Request`/`Response` only, so the same build runs on Cloudflare Workers,
Node 20+ and Bun.

```
@willyim/idp                core: OIDC client + server sessions
@willyim/idp/drizzle        the session store, and the `idp_session` table
@willyim/idp/react-router   the auth route and the loader guards
@willyim/idp/schemas        the management API: every method (`methods`) and wire shape, as zod schemas
```

## Install

```sh
npm install @willyim/idp
```

`drizzle-orm` is an optional peer dependency, needed only by the `/drizzle`
subpath. The `/react-router` subpath imports nothing at all — it just produces
`Response`s.

## Standard installation

Four touch-points: a factory, a context wire-up, one route, one migration.

**`app/lib/idp.server.ts`**

```ts
import { createIdp } from "@willyim/idp"
import { drizzleSessions } from "@willyim/idp/drizzle"

import * as schema from "~/db/schema"

export function getIdp(env: AppEnv, db: AppDb) {
  return createIdp({
    issuer: "https://idp.willy.im/auth",
    clientId: env.IDP_CLIENT_ID,
    clientSecret: env.IDP_CLIENT_SECRET,
    sessions: drizzleSessions(db, schema.idpSession),
    session: { secret: env.SESSION_SECRET, expiresIn: "30d" },
  })
}

export type Idp = ReturnType<typeof getIdp>
```

**`app/db/schema.ts`** — re-export the table so `drizzle-kit generate` sees it:

```ts
export { idpSession } from "@willyim/idp/drizzle"
```

**`workers/app.ts`** — built once per request, injected via load context:

```ts
const idp = getIdp(appEnv, db)
const session = await idp.getSession(request)

return requestHandler(request, {
  env,
  cloudflare: { env, ctx },
  db,
  services,
  idp,
  getSession: async () => {
    if (!session) return null
    const local = await db.query.owners.findFirst({ where: { email: session.email } })
    return { sessionUser: session, currentUser: local ?? null, isAdmin: session.can("admin") }
  },
})
```

**`app/routes/auth.$.tsx`** — serves `/auth/login`, `/auth/callback`, `/auth/logout`,
`/auth/me` and `/auth/backchannel-logout` ([below](#back-channel-logout)):

```ts
import { createAuthRoute } from "@willyim/idp/react-router"

const authRoute = createAuthRoute(({ context }) => context.idp)

export const loader = authRoute.loader
export const action = authRoute.action
```

Export the two handlers separately rather than destructuring in the `export`
statement. `export const { loader, action } = …` works in dev but fails the
production build — react-router's route-exports plugin strips server-only
exports from the client bundle and cannot remove a destructured one
("Cannot remove destructured export").

Then guard whatever needs guarding:

```ts
import { requirePermission, requireSession } from "@willyim/idp/react-router"

export async function loader(args: Route.LoaderArgs) {
  const session = await requireSession(args) // redirects to login, preserves ?next=
  const admin = await requirePermission(args, "admin") // 403 without it
}
```

For code that can't reach a loader — a client-only route, a widget mounted
outside the router, a fetch from a worker — the same route answers `/auth/me`:

```ts
const { user } = await fetch("/auth/me").then((r) => r.json())
// 200 { user: PublicSession }  ·  401 { user: null }
```

A server-rendered page should keep using `requireSession`: `/auth/me` is the
same data, one network hop later.

## Env

| Var                                   | Purpose                  |
| ------------------------------------- | ------------------------ |
| `IDP_CLIENT_ID` / `IDP_CLIENT_SECRET` | OIDC handshake           |
| `SESSION_SECRET`                      | signs the session cookie |

Register `https://your-app/auth/callback` as a redirect URI in the IdP console.

## How a session works

The cookie holds an **HMAC-signed opaque session id**. The signature is checked
before the store is touched, so a junk cookie never costs a query. Everything
else is in the row.

`getSession`:

```
verify cookie signature      -> invalid/absent: null
load row                     -> missing/expired: null
now - syncedAt < freshness   -> return as-is                  (common path, one read)
otherwise                    -> userinfo(accessToken)
    access token expired     -> refresh first
    401                      -> refresh, retry once
    refresh fails            -> delete row, return null       (revoked at the IdP)
    IdP unreachable          -> serve cached claims, retry next request
    ok                       -> update claims + syncedAt, return
```

Permissions are a TTL-cached projection, not a login-time snapshot. A permission
revoked at the IdP stops granting access within the freshness window — minutes,
not session-lengths. The per-freshness `/userinfo` call doubles as a liveness
ping, which is how revocation reaches the app.

Instant revocation is a row delete: `idp.destroyAllSessions(sub)` logs a subject
out of every browser on their next request. [Back-channel logout](#back-channel-logout)
lets the IdP do it for you.

## Session lifetimes

| Setting             | Default | Meaning                                                          |
| ------------------- | ------- | ---------------------------------------------------------------- |
| `expiresIn`         | `7d`    | idle timeout; slides on use                                      |
| `updateAge`         | `1d`    | how far into its life a session must be before the expiry slides |
| `freshness`         | `5m`    | how long cached claims are trusted                               |
| `absoluteExpiresIn` | —       | hard cap measured from login                                     |

When the IdP advertises a per-app ceiling (`session_max_age` in its discovery
document), a longer `expiresIn` is clamped to it with a warning in development.
No ceiling advertised, no clamp.

Sliding the row past the browser cookie's own `Max-Age` needs one line: when the
expiry moves, `session.renewCookie()` returns the `Set-Cookie` to attach.

```ts
const session = await idp.getSession(request)
const renew = session?.renewCookie()
if (renew) response.headers.append("set-cookie", renew)
```

## API

### `createIdp(options)`

```ts
idp.getSession(request): Promise<Session | null>
idp.startLogin({ redirectUri, next?, prompt?, loginHint? }): Promise<{ url, headers }>
idp.completeLogin(request, { redirectUri }): Promise<{ session, headers, next }>
idp.destroySession(request): Promise<Headers>
idp.destroyAllSessions(sub): Promise<void>
idp.backchannelLogout(request): Promise<Response>   // the IdP's logout POST, answered
idp.logout(request, { redirectTo?, idpLogout? }): Promise<{ headers, url }>
idp.client: IdpClient
```

`Session` carries claims and never tokens, so it is safe to project into loader
data:

```ts
type Session = {
  id: string
  sub: string
  email: string
  name: string | null
  image: string | null
  permissions: string[]
  workspaces: { id; slug; name; domain; role }[]
  actor: { sub; email? } | null // RFC 8693 `act` — audit only, never authorize on it
  createdAt: Date
  expiresAt: Date
  can(permission: string): boolean
  renewCookie(): string | null
}
```

`can()` matches exactly, and honours `resource:*` and `*` grants — so a grant of
`kirby:*` covers `kirby:read` and a per-instance `kirby:thread:t_7f3a` alike
(see [Resource-scoped grants](#resource-scoped-grants)).

`image` is effectively always set against the willy.im IdP: it renders a
deterministic [blobatar](https://blobatar.dev) for anyone who never uploaded a
picture, so `<img src={session.image} />` needs no fallback of its own. The type
stays nullable for other issuers. Show `session.name || session.email` — a name
is a person, an email is a login.

### `publicSession(session)`

`Session` as JSON, without the methods and without the session id — the shape
that is safe to hand a browser. This is what `/auth/me` (below) returns, and
what your own `/me` should.

### `createIdpClient(options)` — the OIDC relying party on its own

```ts
client.authorizationUrl({ redirectUri, state, codeChallenge, scopes?, prompt? }): Promise<string>
client.exchangeCode({ code, redirectUri, codeVerifier }): Promise<Tokens>
client.refresh(refreshToken): Promise<Tokens>
client.userinfo(accessToken): Promise<Claims>
client.logoutUrl({ idToken, redirectTo }): Promise<string | null>
client.discover(): Promise<Discovery>
```

Discovery is derived from `issuer` and memoized per instance. PKCE is not
optional. `Claims` arrive with the `https://willy.im/*` namespace unwrapped —
`claims.permissions`, not `claims["https://willy.im/permissions"]`.

### `@willyim/idp/drizzle`

```ts
idpSession                        // the SQLite/D1 table, named `idp_session`
idpSessionSqliteTable(name?)      // …under another name
idpSessionPgTable(name?)          // the Postgres equivalent
drizzleSessions(db, table)        // -> SessionStore
```

### Session stores

`SessionStore` is five methods, so swapping drizzle out is not a project:

```ts
type SessionStore = {
  get(id): Promise<SessionRecord | null>
  create(record): Promise<SessionRecord>
  update(id, patch): Promise<SessionRecord | null>
  delete(id): Promise<void>
  deleteBySub(sub): Promise<void>
}
```

`memorySessions()` ships for tests and single-process development.

## Logout

`/auth/logout` destroys the local session _first_, then redirects to the IdP's
`end_session_endpoint` (read from discovery, never hardcoded) so the SSO session
ends too. If that endpoint is unavailable the visitor simply lands back on the
app — logout never leaves anyone signed in locally.

RP-initiated logout needs the OAuth client registered for it at the IdP:

- `enable_end_session` must be set, or the IdP answers `401 invalid_client`.
- your post-logout URL must be listed in `post_logout_redirect_uris`, or the IdP
  ends the session and leaves the visitor there.

Until both are configured, pass `idpLogout: false` to `createAuthRoute` to keep
logout app-local.

## Back-channel logout

When someone's access to your app ends at the IdP — they sign out there, a
superadmin signs them out everywhere, an impersonation ends, or they are removed
from your app — the IdP POSTs a logout token
([OIDC Back-Channel Logout 1.0](https://openid.net/specs/openid-connect-backchannel-1_0.html))
to your app, and their sessions here end at once instead of at the next
`/userinfo` refresh.

`createAuthRoute` serves it at `<basePath>/backchannel-logout` (`/auth/backchannel-logout`
by default). It takes `logout_token` from the form body, verifies it against the
IdP's JWKS (from discovery) and checks `iss` (your `issuer`), `aud` (your `clientId`),
the `http://schemas.openid.net/event/backchannel-logout` event, no `nonce`, an
`iat` under five minutes old and `typ: logout+jwt` when present. Then it calls
`destroyAllSessions(sub)`. It answers 200 on success, 400 `{ error: "invalid_request" }`
for anything else, both with `Cache-Control: no-store`; GET is a 405. Without
react-router, hand the POST to `idp.backchannelLogout(request)`.

The token's `sid` names one IdP session, but the session store doesn't record it,
so every session of `sub` in your app ends. A token from a member removal has no
`sid`.

Register the URI once, with a key that holds `app:update` in your app:

```ts
const api = createManagementApi({ baseUrl: "https://idp.willy.im", token: env.IDP_MANAGEMENT_KEY })
await api.call("applications.update", { backchannelLogoutUri: "https://app.example.com/auth/backchannel-logout" }, { app: "notes" })
// null removes it
```

It must be absolute https with no fragment, and reachable from the IdP. An app
with no URI registered keeps working; it notices a lost session at its next
token refresh.

## Testing

Inject `fetch` and use the in-memory store; nothing needs the network.

```ts
const idp = createIdp({
  issuer: "https://idp.test/auth",
  clientId: "test",
  clientSecret: "test",
  fetch: stubbedFetch,
  sessions: memorySessions(),
  session: { secret: "test", secure: false },
  now: () => clock, // the clock every session decision reads
})
```

## End-user API keys

Keys an app's own users create to call *that app's* API. The IdP is the key
store: the app mints, lists, revokes and validates `wak_…` tokens through the
IdP's `user_keys` methods and never persists a plaintext or a hash.

```ts
import { createUserKeys } from "@willyim/idp"

const keys = createUserKeys({
  baseUrl: "https://idp.willy.im", // the API is at the root, not under /auth
  token: env.IDP_MANAGEMENT_KEY, //  the app's own wim_… key
  app: "luchy",
  cache: { ttlMs: 60_000 }, // validation cache; revocation lag is bounded by it
})

// Mint — the plaintext exists exactly once, in this response.
const minted = await keys.create({
  userId: session.userId,
  name: "cli",
  // A declared permission, or `<type>:<id>` for an instance the app lists —
  // anything else is a 422 (`unknown_scopes` / `unknown_resource`).
  scopes: ["analytics:read", "kirby:thread:t_7f3a"],
  workspaceId: session.workspaceId,
})

// Check, on the request path.
const auth = await keys.authenticate(request, { scopes: ["analytics:read"] })
if (!auth.ok) return new Response(auth.reason, { status: auth.status })
auth.key // { kind: "user", keyId, userId, workspaceId, scopes, name, delegate, actor? }, or an app token's
```

`authenticate` reads `Authorization: Bearer …`, then `X-API-Key`, and returns a
result rather than throwing so the caller owns the response shape. Required
scopes match the way `grants()` does: `*` covers everything, `ns:*` covers
`ns:…`. The same call accepts [app tokens](#app-tokens), as `kind: "app"`. Underneath,
`validate` caches verdicts by digest of the token (60s for a hit, 10s for a
miss, never for a failed round trip) and collapses concurrent checks of the same
token into one request. Revoking through some other channel is visible only once
the entry expires; `forget(token)` drops it immediately when you hold the
plaintext.

Filter with `list({ userId, workspaceId })`, revoke with `revoke(id)`. Scope
enforcement is the app's job — the IdP stores the scopes and reports them.

### Agents acting for people: delegating keys

An agent that calls the app for several people (a bot taking requests from a
team) holds one **delegating key**, minted with `delegate: true`, and names the
person on each request in the `On-Behalf-Of` header, as their IdP user id:

```ts
await keys.create({ userId: ownerId, name: "Butler", scopes: ["invoices:read", "invoices:write"], delegate: true })

// The agent's request
fetch("https://invoices.example/api/expenses.ingest", {
  headers: { authorization: `Bearer ${butlerKey}`, "On-Behalf-Of": graceUserId },
})
```

`authenticate` reads the header and sends it to the IdP (`validate(token, { onBehalfOf })`
does the same by hand). The verdict is the person, not the key's owner:

```ts
{
  kind: "user",
  userId: "<grace>",                // who the call is for
  scopes: [...],                    // what the key AND grace both hold, never more than either
  workspaceId: "<the key's>",
  delegate: true,
  actor: { keyId, name: "Butler", ownerId }, // who really acted
  // keyId, name: the key's
}
```

Build the principal for `userId` and record `actor` as who acted (kit:
`` actor: { id: `apikey:${key.actor.keyId}` } ``). The IdP refuses with `valid: false` and a
reason: `not_delegating` for a key minted without `delegate: true` (and for an app token),
`target_not_member` when the person isn't a member of the app. Like any user key, it reads
`revoked` once its owner stops holding a scope it carries. Without the header a delegating
key acts as its owner. Each person's verdict is cached on its own; `forget(token)` drops all of them.

Only for **secret** credentials. A key embedded in a web page — an analytics
ingest token, say — identifies a site rather than a user, cannot be kept secret,
and must not pay a round trip per hit. Keep those in the app's own table and
gate them on `Origin` plus rate limiting.

## App tokens

An IdP [admin key](#admin-keys) holds every permission on every app, so it never
goes to one. Like a GitHub App's private key, it is exchanged at the IdP for an
installation token: a `wat_…` **app token**, bound to one app and living an hour
at most. Whoever holds the admin key — an agent, a script, a cron job — calls
apps with app tokens only. An app that logs or leaks one gives away at most an
hour of itself; the token opens no other app and is worthless against the IdP.

```ts
import { createAppTokens } from "@willyim/idp"

const tokens = createAppTokens({
  baseUrl: "https://idp.willy.im",
  token: env.IDP_ADMIN_KEY, // an IdP-level admin key: the IdP mints for no one else
})

// ["*"]: everything the admin may do in that app.
const { token, expiresAt } = await tokens.get("invoices")
await fetch("https://invoices.willy.im/api/clients.list", {
  method: "POST",
  headers: { authorization: `Bearer ${token}` },
})

// Narrowed to declared permissions or `<type>:<id>` grants, and to one workspace.
await tokens.get("invoices", { scopes: ["clients:read"], workspaceId: "ws_1" })
```

`get` mints through `app_tokens.mint` in the app (superadmin only; scopes
resolve like an end-user key's, `"*"` allowed) and keeps the token per (app,
scopes, workspace) until a minute before it expires. Concurrent callers share
one mint, and a failed mint is never cached. Every mint is audited against the
app as `app_token` / `issue`, naming the admin key.

The app wires nothing new: the token arrives like any key, and the same
`createUserKeys().authenticate` call validates it as `kind: "app"`:

```ts
const auth = await keys.authenticate(request, { scopes: ["clients:read"] })
if (!auth.ok) return new Response(auth.reason, { status: auth.status })
if (auth.key.kind === "app") {
  auth.key.issuedBy // "adminkey:<id>" | "user:<id>": who minted it — act and audit as them
  auth.key.name // the admin key's name, or the admin's email
}
```

Treat an app token as its issuer acting in the app. Its `scopes` are grants —
`["*"]` makes the issuer a superadmin in every workspace, or only in
`workspaceId` when the token is bound to one — so never filter `"*"` out of an
app token. Keep refusing `"*"` on a user key, where the IdP never issues it. A
token is only as good as its issuer: once the admin key that minted it is
revoked or expires, or its admin leaves the IdP's allowlist, it validates as
`revoked`.

## Resource-scoped grants

A permission names a surface (`kirby:read`). When the honest grant is one thing
inside it — one conversation, one document, one workspace — the app declares a
resource **type** in its catalog and the grant becomes `<type>:<id>`:

```ts
await api.call(
  "catalog.declare",
  {
    permissions: ["kirby:read", "kirby:write"],
    resourceTypes: [
      {
        type: "kirby:thread", // grants compose as kirby:thread:<id>
        label: "WhatsApp conversation", // what the console calls one
        list: "https://bender.romo.fyi/idp/resources/kirby-thread",
      },
    ],
  },
  { app: "bender" },
)
```

The IdP never stores the instances. When someone picks one in the console, or a
key is minted for one, it GETs the type's `list` URL and reads
`{ resources: [{ id, label, description? }] }` (`ResourceListSchema` in
`@willyim/idp/schemas`). The call carries a one-minute JWT the IdP signs with
its OIDC key — `aud` is the list URL, the permissions claim is
`idp:resources:list` — which the app verifies exactly as it verifies an MCP
access token:

```ts
import { createResourceServer, RESOURCE_LIST_PERMISSION } from "@willyim/idp"

const listing = createResourceServer({
  issuer: "https://idp.willy.im/auth",
  resource: "https://bender.romo.fyi/idp/resources/kirby-thread",
})

const auth = await listing.authenticate(request, { permissions: [RESOURCE_LIST_PERMISSION] })
if (!auth.ok) return new Response(auth.error, { status: auth.status })
return Response.json({ resources: threads.map((t) => ({ id: t.handle, label: t.title })) })
```

`id` is the stable, opaque handle the grant will name — never an alias — and
is one segment (no colon, no `*`, no whitespace). On the consuming side nothing
changes: the composed string arrives in `permissions` / `scopes`, and
`grants(permissions, "kirby:thread:t_7f3a")` is true for that grant, for
`kirby:*`, and for `*`. App admins hold `<type>:*` for every declared type. A
grant whose instance later disappears stays on the key and simply matches
nothing; removing it is a console act, not the app's.

The full contract — token claims, every error shape, what happens when the
list is unreachable — is in
[`apps/idp/docs/resource-scopes.md`](../../apps/idp/docs/resource-scopes.md).

## Linked identities

A user's ids on *other* systems — their Slack member id, their WhatsApp number,
a Telegram id — pinned to their IdP user. The point is that an app hearing from
someone on Slack asks the IdP "who is this, and what may they do here?" and gets
the same answer a browser session for that person would carry. The app keeps no
table of Slack ids: the one it would write is exactly the allowlist the IdP
exists to replace.

Linking is **superadmin-only** — a link asserts identity with nothing to prove
it, so no app and no member may do it:

```sh
curl -X POST https://idp.willy.im/api/identities.link \
  -H "authorization: Bearer wim_<admin key>" -H "content-type: application/json" \
  -d '{"userId":"<userId>","provider":"slack","externalId":"U0AAE7LAATD","label":"house workspace"}'
```

Resolving is app-scoped and needs `identity:resolve` on the app's own key:

```ts
import { createIdentities, grants } from "@willyim/idp"

const identities = createIdentities({
  baseUrl: "https://idp.willy.im",
  token: env.IDP_MANAGEMENT_KEY, // the app's wim_… key, with identity:resolve
  app: "bender",
})

// On every inbound Slack message:
const who = await identities.resolve("slack", event.user)
if (!who.found) return                               // store it, do not answer
if (!grants(who.permissions, "chat:respond")) return // they exist, this app never granted them
who.userId // the IdP user — the same id a session or a wak_ key would carry
```

`permissions` are the user's product permissions for **the asking app**,
computed by the same code the claims hook runs at token mint: an admin member
gets the whole catalog, a plain member gets their grants, a linked user with no
membership resolves as `found: true` with none. `found: false` is a miss, not an
error, and is the common case in any shared channel.

Verdicts are cached by `(provider, externalId)` — 60s for a hit and for a miss,
both tunable via `cache` — and concurrent lookups of the same pair share one
round trip. A failed round trip is never cached. The miss TTL bounds how fast a
*new* link takes effect; call `forget(provider, externalId)` after one you made
yourself. The provider is case-insensitive; the id is exact, as the other
system spells it.

## The management API

Every IdP capability is one semantic method (`service.method`), served by
[`@willyim/kit`](../kit/README.md): `POST /apps/<app>/api/<service>.<method>`
for an app's methods (the app is the tenant), `POST /api/<service>.<method>`
for IdP-level ones, each with `/openapi.json` and `/llms.txt` beside it,
filtered to what the key may call — and MCP at `/mcp` and `/mcp/<app>`. The
helpers above are sugar over it; `call` reaches all of it:

```ts
const api = createManagementApi({ baseUrl, token })
await api.call("members.invite", { email: "a@b.test", role: "member" }, { app: "luchy" })
const { applications } = await api.call("applications.list", undefined) // IdP level: an admin key
```

Names, inputs and outputs come from the `methods` table in
`@willyim/idp/schemas`, the one the IdP's method contracts are written from:
a wrong name, input or missing `app` is a compile error, and an answer that
doesn't match its schema throws instead of reaching your code as `undefined`.
Errors arrive as the IdP answers them, in an `IdpError` (`status`, `body`):
400 `{ error, fields }` for invalid input, 403 for a missing permission, 404 for
an app the key holds nothing in or a row that isn't there, 409 for a business
rule, 422 for a scope or URL the app's catalog doesn't admit, 502 when the
app's own resource list can't be read.

| service | methods |
| --- | --- |
| `applications` | `list`, `register` (IdP level); `get`, `update`, `delete`, `rotate_secret` |
| `clients` | `list`, `delete` (IdP level): what people connect, like Claude |
| `catalog` | `declare` |
| `members` | `list`, `invite`, `set_access`, `remove` |
| `invitations` | `list`, `resend`, `revoke` |
| `workspaces` | `list`, `create`, `people`; `list_all` (IdP level) |
| `workspace_members` | `list`, `set`, `remove` |
| `management_keys` | `list`, `mint`, `revoke` |
| `admin_keys` | `list`, `mint`, `revoke` (IdP level) |
| `user_keys` | `list`, `mint`, `revoke`, `validate` |
| `app_tokens` | `mint` |
| `identities` | `resolve`; `list`, `link`, `unlink` (IdP level) |
| `users` | `list`, `find`, `sign_out_everywhere` (IdP level); `impersonate` (console only) |
| `audit` | `list` |

### Admin keys

Most management endpoints take a scoped `wim_` key, which is bound to one
application and carries an explicit permission set. IdP-level work — registering
an application, listing users across apps — needs superadmin instead, and for
that there are **admin keys**: `admin_keys.mint` mints a named, optionally
expiring, revocable credential that holds every permission on every app. Mint
one per agent, so the audit trail records `adminkey:<id>` rather than an
anonymous shared secret, and revoke it when that agent is done.

```ts
const { token } = await api.call("admin_keys.mint", {
  name: "release-bot",
  expiresAt: "2026-12-31T00:00:00.000Z",
})
// Shown exactly once. Presented like any other key:
//   Authorization: Bearer wim_…
```

There is no static superadmin secret: every bearer the IdP accepts is a key row
it issued, so every superadmin action names a revocable credential.

**Break-glass.** If every admin key is lost, recover by writing one bootstrap
key straight into D1 — insert an `api_key` row with `application_id` NULL and
`key_hash` set to the SHA-256 hex digest of a token you generate — then use it
to mint a real key via `admin_keys.mint` and revoke the bootstrap row through
`admin_keys.revoke`.

The OIDC endpoints are not management methods and never will be: they are
standards-defined and discovered at runtime from `.well-known`.

## Licence

MIT
