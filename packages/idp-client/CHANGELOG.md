# @willyim/idp

## 2.3.0

### Minor Changes

- d96ae34: An app can register where it gives help (`help` in `applications.update`): an email address or an https page, shown at its sign-in to whoever can't get in.

## 2.2.0

### Minor Changes

- af0d3a1: An application has a `logo` (the text of an SVG file), a `color` and `sites` (its other names, by address): part of its registration, set with `applications.register` and `applications.update`.
- 834402b: `clients.list` and `clients.delete`: the programs people connect to the apps, like Claude. `applications.list` answers only applications.

## 2.1.0

### Minor Changes

- 18d3127: Delegating keys: an agent acts for the app's members. `user_keys.mint` takes `delegate: true`, and `user_keys.list` reports `delegate`. `user_keys.validate` takes `onBehalfOf` (an IdP user id): a delegating key then answers as that member, with `userId` theirs, `scopes` the ones both the key and the member hold, and `actor: { keyId, name, ownerId }` naming the key; any other credential reads `valid: false, reason: "not_delegating"`, a non-member `"target_not_member"`. Every `kind: "user"` verdict carries `delegate`. `createUserKeys().authenticate(request)` reads the `On-Behalf-Of` header (`ON_BEHALF_OF_HEADER`, `readOnBehalfOf`) and sends it; `validate(token, { onBehalfOf })` does the same by hand, and each member's verdict is cached apart (`forget(token)` drops them all). `createResourceServer` verdicts carry `actor`, the RFC 8693 `act` claim (an impersonating admin), or null.
- 18d3127: OIDC Back-Channel Logout. `createAuthRoute` also serves `POST <basePath>/backchannel-logout` (and `idp.backchannelLogout(request)` answers it outside react-router): it verifies the IdP's logout token against its JWKS (`iss`, `aud` = the client id, the back-channel logout event, no `nonce`, a fresh `iat`, `typ: logout+jwt` when present), ends every session of its `sub`, and answers 200, or 400 for a bad token, never cached. Register the URI with `applications.update({ backchannelLogoutUri })`; `Application` carries `backchannelLogoutUri`. New method `users.sign_out_everywhere` (IdP level). `BACKCHANNEL_LOGOUT_EVENT` is exported. The JWT verification behind `createResourceServer` is now shared with the logout receiver; its behaviour is unchanged.

## 2.0.2

### Patch Changes

- b79e50a: Fix an open redirect in `safeNext`: it rejected `//host` but let `/\host`, `/%5Chost` and `/%09/host` through, which browsers follow off-site after sign-in. It now accepts only same-origin absolute paths — a single leading `/` not followed by `/` or `\`, no backslash, control character or whitespace in the raw or percent-decoded value, and resolving to the same origin — and `completeLogin` re-checks the `next` it reads back from the state cookie. Paths with encoded whitespace (`/search?q=a%20b`) or malformed percent-encoding now fall back to the default redirect. kit picks up the fixed idp.

## 2.0.1

### Patch Changes

- d7d97d9: Link the npm pages to the new project sites, willy.im/kit and willy.im/idp.

## 2.0.0

### Major Changes

- bb4c6f4: The IdP no longer serves `/api/v1`, and the SDK drops what spoke it: `createManagementApi(...).request(method, "/api/v1/…")`, the `@willyim/idp/schemas/openapi` entry point (`buildOpenApiDocument`) and the `openapi/idp-api.json` snapshot are gone. `call("<service>.<method>", input, { app })` reaches every method; the IdP serves each caller's OpenAPI document at `/openapi.json` (`/apps/<app>/openapi.json` inside an app), with `/llms.txt` beside it.

## 1.0.0

### Major Changes

- 1c322f5: The management API moves onto the IdP's semantic methods (served by `@willyim/kit`). `createUserKeys`, `createAppTokens` and `createIdentities` keep their signatures; underneath they now call `POST /apps/<app>/api/user_keys.validate` (`.list`, `.mint`, `.revoke`), `app_tokens.mint` and `identities.resolve` instead of `/api/v1`, so they need an IdP that serves those (this release's).

  New: `createManagementApi(...).call("members.invite", input, { app })` reaches every method, typed from the `methods` table in `@willyim/idp/schemas` (name → scope, input, output), which the IdP's method contracts are written from. Errors are the IdP's as they arrive, in an `IdpError`: 400 `{ error, fields }` for invalid input (it was 422 `validation_error`), `{ error }` with a message otherwise; refused scopes stay 422 and an unreadable resource list 502.

  `MemberSchema` gains `productPermissions` (default `[]`); `InviteMemberInput.email` is trimmed.

  `request(method, "/api/v1/…")` still works against the IdP's `/api/v1`, which is kept until every app is on this major.

## 0.8.0

### Minor Changes

- 01d9a27: App tokens, GitHub-App style: an IdP admin key never goes to an app. `POST /api/v1/apps/{app}/tokens` exchanges it for a short-lived (at most 1h) `wat_` token bound to that app, carrying `["*"]` unless narrowed to `scopes` or one `workspaceId`. `createAppTokens({ baseUrl, token })` mints them: `get(app, { scopes?, workspaceId? })` reuses a token until a minute before it expires, and concurrent callers share one mint. Apps validate app tokens through the existing user-key validation: `UserApiKeyValidationSchema` hits now carry `kind` (`"user"`, or `"app"` with `issuedBy`), and `createUserKeys().authenticate` checks required scopes wildcard-aware (`*`, `ns:*`). New in `@willyim/idp/schemas`: `CreateAppTokenInput`, `AppTokenCreatedSchema`, `APP_TOKEN_TTL_S`.
- 7d335b2: Workspace membership in the management API: `GET`/`PUT /api/v1/apps/{app}/workspaces/{workspaceId}/members` and `DELETE …/members/{userId}`, with `SetWorkspaceMemberInput`, `WorkspaceRoleSchema` (`owner` | `admin` | `member`) and `WorkspaceMemberSchema` in `@willyim/idp/schemas`. These write the rows the workspaces claim carries; until now nothing could.
