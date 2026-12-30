# idp — one identity for all my apps

`idp.willy.im` is a standards-based **OAuth 2.1 / OpenID Connect provider**. Apps
add "Sign in with Guachi" instead of building their own auth, and the IdP owns
the user's identity, profile, and access. The goal: **delete account-handling code
from every other project** and centralize it here.

People know it as **Guachi**, from *guachimán*, the Dominican watchman. When to write "Guachi" and
when "El Guachi" is in [`app/lib/brand.ts`](app/lib/brand.ts), where the name lives. `idp`, `idp.willy.im`
and `@willyim/idp` are identifiers and keep theirs. Who he is, how he talks and how he looks is in [`docs/guachi.md`](docs/guachi.md).

Website: [willy.im/idp](https://willy.im/idp)

React Router 7 + Cloudflare Workers + D1 + Better Auth.

## Principles

- **One user store, many apps.** A person has a single identity across
  every app — never per-app accounts.
- **Authentication is central; authorization is per-app.** Anyone can prove who
  they are; each application decides who gets in and what they can do.
- **The application is the boundary.** Each app owns its admins, members,
  workspaces, settings, branding, and its own domain. No separate
  "organization" tier until a tenant needs to own multiple apps.
- **Permissions, not hardcoded roles.** Apps declare a permission catalog; the IdP
  resolves a user's permissions and emits them as token claims; the app enforces.
- **Tenant resolution by hostname, never query params.**

## Roles

- **Superadmin** — an IdP-level concept (currently a static allowlist: `hey@willy.im`).
  Manages every app.
- **App admin** — created automatically for whoever creates an app; can be granted
  to others. Has all permissions *for that app* (manage workspaces, members,
  settings, OAuth secret) and can impersonate that app's users.
- **App member** — granted specific permissions from the app's catalog.

## Domain model

```
Application (e.g. app1)
├── settings        allowSignup, branding, user-metadata
├── members         (user, role: admin | member, permissions[])
├── workspaces      collaboration boundaries within the app → members
├── oauth client    client_id / secret / redirect_uris
└── domain          idp.app1.com → resolves to this app
User (global)
├── profile         name, avatar, email — edited at the IdP, read by apps
└── app metadata    per-app free-form JSON
```

## Linked identities, and how someone links their own

A **linked identity** pins a user's id on another system — a Slack member id, a
Discord snowflake — to their IdP user, so an app that hears from that system can
ask one question (`identities.resolve`, `POST /apps/{app}/api/identities.resolve`)
and get back the person *and their permissions for that app*. Bender is the
caller that matters: a Discord message arrives carrying nothing but a snowflake.

Linking through the management API is **superadmin-only**, and stays that way: a
link asserts "this external account IS this person" with nothing to prove it.

**`/link/discord` is the exception, and it earns it.** Instead of trusting an
assertion, it makes Discord prove the claim — the user signs in to willy.im,
consents on Discord's own page, and the callback tells us which snowflake owns
the account that consented. Because the proof is the OAuth round trip and not a
secret in the URL, the link is safe to post in a channel other people can read:
whoever completes it links *their* account and nobody else's.

That path calls `linkVerifiedIdentity` (identities.server.ts) rather than the
`identities.link` method, and is the only code allowed to skip the superadmin gate. It
skips *only* that gate — an external id already pinned to someone else is still
refused rather than moved, because proving you control a Discord account does
not entitle you to take it off whoever holds it.

Linking grants nothing. It answers "who is this"; what they may do stays an
admin's decision in the console. A freshly linked person is known and has no
permissions, exactly where a new member starts.

Config: `DISCORD_CLIENT_ID` (a `var` — it is public) and `DISCORD_CLIENT_SECRET`
(a Worker secret). Both absent ⇒ the provider is not registered and the page
says so, rather than the Worker failing to boot over a feature this deployment
does not use. The redirect URI to register with Discord is
`https://idp.willy.im/auth/callback/discord` — note `basePath` is `/auth`, not
Better Auth's default `/api/auth`.

`disableSignUp` is load-bearing on that provider: without it, "Login with
Discord" would mint a willy.im account for anyone who found the endpoint, with an
email Discord may not have verified.

## Google sign-in

"Continue with Google" on `/login`, and "Connect Google" on `/account`. On when the
Worker secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set; without
them neither shows and nothing else changes.

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

The Google OAuth client is of type Web application, with one redirect URI per
host: `https://idp.willy.im/auth/callback/google` and
`https://idp.kasso.do/auth/callback/google`.

- **It ends at the app that started it.** The oauth-provider plugin keeps the
  authorize request in the OAuth state while the person is at Google, and the
  callback resumes it. A failure returns to the same `/login` URL, so another way
  in still ends there.
- **Invite-only holds.** The `allow_signup` gate reads the app from that same
  state (`clientIdFromSignInRequest`), because the callback's own request names
  none.
- **Which account it opens.** Someone already connected is matched by Google's
  permanent id. The first time, by email, and only when Google runs that mailbox:
  Gmail, or a Workspace domain. For any other address Google's "verified" can be
  years old, so the person signs in with an emailed code and connects Google from
  `/account` (`app/lib/google.server.ts`).

## Ending at the app

A sign-in ends in the app that started it, also when its authorize request is gone.
The request resumes when it can. When it can't, `/continue?client_id=…` sends the
person to the app's own login, which starts a new request, and with a session here
that takes them straight in (`app/lib/way-back.server.ts`):

- **The button in the code email.** The link carries what `/login` had on its URL.
  Mail is often read in another browser, where the app doesn't know the request it
  started, so a new one is the only kind that works in both.
- **An invitation**, which never had a request. Its link opens the app's door with
  their email filled in (`invite`, its token, says who invited them).
- **A request that expired** (10 minutes) on `/login`, `/name` or `/consent`.

The address comes from the app's redirect URI: `<origin>/auth/login` next to
@willyim/idp's `<origin>/auth/callback`, else the app's home page. Only for our own
applications: anyone can register an OAuth client (Claude does), so those resume
their request or start over from where they came.

## What people read

People enter an app, and Guachi is the guard who checks them at its door. So every
sign-in page is that door (`app/components/doorway.tsx`), painted in the app's color
with its logo and name in white, and the guard, whose line is the page's heading. The
guard moves (`app/app.css`), except for people whose device asks for less motion.

The name, `logo` and `color` are part of the app's registration, like its redirect
URIs: given to `applications.register` (over the API or MCP, there is no form for it),
and changed in the console, or by the app with its own key.

```ts
await api.call("applications.update", { logo: await readFile("logo.svg", "utf8") }, { app: "invoices" })
```

`logo` is the SVG itself, not its address, so an app can register before it is
deployed and its door never waits for it. It is only the mark, light and with no
background, and `color` is dark enough to read white on it. The IdP refuses anything
that isn't an SVG that stands by itself, keeps the logo it had, and only ever draws it
as an image, where an SVG can't run scripts. An app with another name at another
address, like Ink in Bender, lists it in `sites`. Without a logo, the door shows the
first letter of the name. Clients that registered themselves (Claude) never get one:
anyone could register with someone else's.

Whoever doesn't hold the app's key changes them with the `set-app-look.yml` workflow,
which writes the same registration and deploys nothing:

```bash
gh api repos/wovalle/willy.im/dispatches -f event_type=set-app-look \
  -f "client_payload[app]=invoices" -f "client_payload[logo]=$(cat logo.svg)"
```

Whoever comes on the way to no app, and isn't an admin, gets the doors that open for
them: `/apps`.

The sign-in pages (`/login`, `/name`, `/consent`, `/apps`) and the code email are in Spanish or English: the language picked on the page, else the
browser's (`app/lib/lang.ts`). An invitation is in both, because nothing says which
one the invited person reads. The words are in `app/lib/login-copy.ts` and
`app/lib/emails.ts`. The console is in English.

An email is the app's, with its name, icon and color, and doesn't mention Guachi. All of them are
sent from one address (`EMAIL_FROM`), under the name of the app.

Consent has two forms. An app that signs people in shows what it will know. A client
that asks for a `resource` (Claude, for an app's MCP server) gets a token with the
person's own permissions there, so the page says it can use that app as them
(`openedApps` in `app/lib/consent.server.ts`).

## What people connect

Claude and other MCP clients are OAuth clients too, but nobody registers them. They
say who they are with a URL (a [Client ID Metadata Document](https://datatracker.ietf.org/doc/draft-ietf-oauth-client-id-metadata-document/)),
so Claude is one client and Claude Code another, for every person and every app. A
client that doesn't do that registers itself, once per connection. Both are in
`app/lib/mcp-clients.server.ts`.

`clients.list` says who still uses each one and `clients.delete` removes them; the
console shows them under the applications.

## What an app gets

- **SSO** via OIDC (`/.well-known/openid-configuration`).
- **Back-channel logout** (OIDC Back-Channel Logout 1.0). When someone's
  access ends, the IdP POSTs a signed logout token to each affected app's
  `backchannelLogoutUri` (set with `applications.update`): on sign-out, a
  superadmin's `users.sign_out_everywhere` (the "Sign out everywhere" button on
  a user's page), the end of an impersonation, or a removal from the app.
  Ending a session tells the apps that hold tokens from it (`sub` + `sid`,
  Better Auth's oauth-provider hook); a removal tells that one app (`sub`, no
  `sid`, `app/lib/session-control.server.ts`). Tokens are signed with the ID
  token key, so the app verifies them with the same JWKS. Delivery is one
  attempt with a short timeout, after the response (`ctx.waitUntil`), and never
  fails the action. `@willyim/idp`'s `createAuthRoute` receives them.
- **Identity + profile**: `id_token` claims + `userinfo`, plus a server-to-server
  profile API. A "Manage profile" link sends users to the IdP and back.
- **An avatar for every user.** `picture` is always populated: the user's own
  image, or a deterministic [blobatar](https://blobatar.dev) the IdP renders at
  `/avatar/:seed`. No app needs a fallback of its own.
- **Per-app workspace + role + permission claims**, scoped to the requesting app.
  A user may belong to multiple workspaces in an app; the token includes *all* of
  them as an array (`https://willy.im/workspaces`), filtered to the requesting app
  only — workspaces from other apps are never visible. The app picks the active
  workspace from the array at request time (by subdomain, URL param, stored
  preference, etc.) without needing a new token.
- **`permissions[]` claim**: a catalog of permission strings declared by the
  app. The IdP resolves each user's granted permissions and emits them as a
  `permissions` array in the token. Apps enforce access against this list with
  `grants()` from `@willyim/idp` (wildcard-aware: `kirby:*`, `*`).
- **`email` on access tokens.** A token granted the `email` scope (clients
  get it by default) carries `email` and `email_verified: true`, only for a
  verified address. A stateless resource server (an MCP endpoint) that grants
  access by email reads it from `token.claims.email`.
- **Resource-scoped grants.** A catalog entry can be a *type* over instances the
  app holds — `kirby:thread` — and a grant is then one instance,
  `kirby:thread:t_14f451b6`. The IdP stores the grant and asks the app for the
  instances when a human picks one; it never keeps the list. See
  [`docs/resource-scopes.md`](docs/resource-scopes.md).
- **API keys** with scoped permissions — machine-readable keys the IdP issues on
  behalf of a workspace or user. Carry the same `permissions[]` model as tokens,
  so they can fully replace app-managed key systems (e.g. tracker ingestion keys).
  A **delegating key** (`user_keys.mint` with `delegate: true`) is an agent's: sent
  with `On-Behalf-Of: <user id>`, it validates as that member of the app, with the
  scopes both the key and the member hold, and `actor` naming the key, so the app
  attributes the call to the person and audits the agent as who acted.
- A management API so agents can provision users/workspaces on your behalf:
  every capability is one [`@willyim/kit`](../../packages/kit/README.md) method,
  served to the console in process, over HTTP (`POST /apps/<app>/api/<service>.<method>`
  inside an app, `/api/<service>.<method>` at the IdP level, each with
  `openapi.json` and `llms.txt` filtered per key) and to agents over MCP (`/mcp`,
  `/mcp/<app>`). The methods live in `app/services/`, the app in `app/kit.server.ts`.

The client side of all this is [`@willyim/idp`](../../packages/idp-client/README.md) —
OIDC client, server sessions, and react-router guards, with no runtime deps.

## Custom domains

`idp.willy.im` is the one canonical IdP. A per-app domain (e.g. `idp.app1.com`) is
not a separate identity store — it's the same IdP served under the app's own
origin so its session cookie is **first-party** (no third-party-cookie blocking).
Setup lives in [`docs/custom-domains.md`](docs/custom-domains.md). Two consequences
to design around:

- **Claim keys are host-independent.** Custom claims use a fixed `willy.im`
  namespace (e.g. `https://willy.im/workspaces`), never the issuer host. The key
  is a unique identifier, not a URL that's fetched, so it must stay constant no
  matter which front served the token. Only `iss` reflects the actual host (clients
  validate JWKS/discovery against it).
- **Cookies are per-domain, so SSO is per-domain.** A session on `idp.app1.com` is
  a separate cookie jar from `idp.willy.im`. The trade is deliberate: first-party
  cookies per app, at the cost of a shared sign-in not carrying across custom
  domains. The OIDC flow itself is unaffected. To get both first-party cookies and
  cross-app SSO later, the custom-domain fronts would silently authorize against a
  canonical `idp.willy.im` session (`prompt=none`) — deferred.

## Status

Built: email (magic-link + OTP), passkey and Google sign-in · OIDC provider
(authorize/token/userinfo/JWKS, RFC 8414 metadata) · per-app workspaces with
role claims · admin console (apps, users, workspaces, app detail) · management
API + OpenAPI · client-secret rotation · custom domains · app admins/members +
invitations · scoped management keys and end-user API keys · linked identities ·
audit · impersonation · back-channel logout · resource-scoped grants · names (asked once at sign-in,
edited in Account).

In progress: per-app user metadata.

Later: editing the rest of the profile · MFA · Organizations tier · SAML / SCIM.

See the [epic](https://github.com/wovalle/willy.im/issues/33).

## Errors

Server errors go to GlitchTip — <https://bugs.romo.fyi>, org `kasso`, project
`idp` — which posts new issues and spikes to `#errors` on bender's Discord.
Reported: anything escaping the Worker, every 5xx Better Auth answers (it
catches endpoint errors itself, so its `onAPIError` hook is the only place to
see them), and loader/action/render errors React Router catches. The DSN is the
Worker secret `GLITCHTIP_DSN`; unset means nothing is sent. Cookies, request
bodies and sensitive query values (`code`, `email`, `state`, …) are not sent
(`app/lib/error-reporting.server.ts`).

## Analytics

Luchy, project `idp.willy.im`. The Worker wraps every request in
`luchy/react-router`'s middleware (`app/lib/luchy.server.ts`), so each mutation
— console form intents, API and MCP calls, auth verbs — becomes a server event,
and the root loader hands `<LuchyScript>` a signed identity: the signed-in user
(`actor` = the admin while impersonating) with `name`/`email` as profile traits,
or a bearer key by its audit label. Events ship only when `APP_ENV` is
`production`, and say which host they come from. The project's ingest key is
the Worker secret `LUCHY_API_KEY`: every visitor can read it in the page, but out
of the repo a copy of this code doesn't report to our project. Without it no
events ship; `.github/workflows/set-luchy-key.yml` changes it. The secret key is
the Worker secret `LUCHY_SECRET_KEY`
(`wrangler secret put LUCHY_SECRET_KEY`); unset means events still ship, but
anonymous.

## Develop

```bash
npm run dev --workspace=idp
npm run test --workspace=idp
npm run db:migrate --workspace=idp     # apply migrations to the local D1
npm run e2e --workspace=idp            # sign in through a real browser
```

`npm run e2e` (Playwright, `e2e/`) builds the IdP with its own local database
and signs people in to two small apps, on a phone, in Spanish and in English:
the code, the button in the email, an invitation, a refusal, and Claude connecting. It
leaves a picture of each screen in `e2e/screenshots/`; in CI they are the
`idp-screenshots` artifact of the run. A first run on a machine needs
`npx playwright install chromium`.

Bindings and vars are in `wrangler.jsonc`; `app/lib/env.ts` is the parsed,
validated view of them.

## Deploy

A push to `main` that touches the IdP (or `packages/kit`, `packages/idp-client`)
deploys it once CI passes: `.github/workflows/deploy-idp.yml` runs the
migrations, `wrangler deploy`, then registers the IdP's own audience on each
host in `oauth_resource` (`scripts/sync-idp-audiences.mjs`). It logs
`oauth_resource` before and after. It needs the repository secret
`CLOUDFLARE_API_TOKEN` (Workers Scripts and D1, edit). To redeploy without a
change, run the workflow by hand. `npm run deploy --workspace=idp` does the same
from a laptop.
