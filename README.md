# willy.im

Monorepo for willy.im — the personal website, **idp**, a self-hosted identity
provider that powers sign-in for every willy.im project, and **ui**, the shadcn
registry its apps install shared components from ([`apps/ui`](apps/ui/README.md)).

Each app is a Cloudflare Worker; see its own `README` and `wrangler.jsonc`.

## Layout

```
apps/
  www/    the willy.im website (React Router 7 + Cloudflare Workers)
  idp/    the identity provider (React Router 7 + Cloudflare Workers + D1 + Better Auth)
  ui/     ui.willy.im, the shadcn registry of shared components (assistant, …)
packages/
  kit/                  @willyim/kit — methods, services, HTTP/OpenAPI, MCP, agent tools, permissions
  idp-client/           @willyim/idp — OIDC client, sessions, react-router guards
  rbac/                 @willyim/rbac — deprecated, re-exports kit
  drizzle_repositories/ generic Drizzle repository layer
  butler/               Telegram / intent utilities
```

## idp

`idp.willy.im` is a standards-based OAuth 2.1 / OpenID Connect provider. Apps add
"Sign in with willy.im" instead of building their own auth, so account-handling
code is deleted from every other project and centralized here.

The design — principles, roles, the domain model, what an app actually gets, and
custom domains — is in **[`apps/idp/README.md`](apps/idp/README.md)**. The client
library apps install is **[`@willyim/idp`](packages/idp-client/README.md)**.

## Develop

```bash
npm install
npm run dev --workspace=www   # the website
npm run dev --workspace=idp   # the identity provider
```

## Packages

```bash
npm run packages:build       # build every package, in dependency order
npm run packages:typecheck
npm run packages:test
npx changeset                # describe a change to a package; required to release it
```

CI (`.github/workflows/ci.yml`) builds, typechecks and tests every package, typechecks and tests the IdP (`apps/idp`), and typechecks and builds the registry (`apps/ui`), on each PR.
`release.yml` runs on `main`: pending changesets become a "Version Packages" PR, and merging
it publishes to npm. See [`.changeset/README.md`](.changeset/README.md). A publish then starts
Renovate, which opens a PR in each app that uses these packages and merges it when that app's checks pass.
