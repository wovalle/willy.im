/**
 * @willyim/idp — login for apps that don't own identity.
 *
 * The IdP is the single source of truth for who someone is and what they may
 * do. The app runs no auth framework: it owns one session table, which is a
 * handle to IdP truth rather than a record of it.
 *
 * Zero runtime dependencies. `fetch` + WebCrypto + `Request`/`Response`, so the
 * same build runs on Cloudflare Workers, Node ≥20 and Bun.
 *
 *   @willyim/idp               this module — client + session
 *   @willyim/idp/drizzle       the session store, and the `idp_session` table
 *   @willyim/idp/react-router  the auth route and the loader guards
 */

export {
  createIdpClient,
  createPkce,
  DEFAULT_SCOPES,
  IdpError,
  SUPPORTED_SCOPES,
  type AuthorizationUrlInput,
  type Discovery,
  type IdpClient,
  type IdpClientOptions,
  type IdpScope,
  type Tokens,
} from "./client.js"

export {
  createIdp,
  DEFAULT_SESSION_COOKIE,
  publicSession,
  type Idp,
  type IdpOptions,
  type PublicSession,
  type Session,
  type SessionOptions,
} from "./session.js"

export { safeNext } from "./safe-next.js"

export {
  memorySessions,
  type MemorySessionStore,
  type SessionRecord,
  type SessionStore,
} from "./store.js"

export {
  grants,
  normalizeClaims,
  PERMISSIONS_CLAIM,
  WORKSPACES_CLAIM,
  type Actor,
  type Claims,
  type Workspace,
} from "./claims.js"

export {
  createManagementApi,
  type ManagementApi,
  type ManagementApiOptions,
} from "./api.js"

// Resource-scoped grants: the permission the IdP's listing token carries, and
// the shapes of a type and an instance. The full set lives in ./schemas.
export {
  RESOURCE_ID_RE,
  RESOURCE_LIST_PERMISSION,
  RESOURCE_LIST_TOKEN_TTL_S,
  RESOURCE_TYPE_RE,
  ResourceInstanceSchema,
  ResourceListSchema,
  ResourceTypeInput,
  ResourceTypeSchema,
} from "./schemas/index.js"

export {
  createUserKeys,
  ON_BEHALF_OF_HEADER,
  readApiKey,
  readOnBehalfOf,
  type AuthenticatedKey,
  type AuthenticateOptions,
  type AuthenticateResult,
  type CreateUserApiKeyInput,
  type ListFilter,
  type MintedUserApiKey,
  type UserApiKey,
  type UserKeyCacheOptions,
  type UserKeys,
  type UserKeysOptions,
  type UserKeyValidation,
} from "./user-keys.js"

export {
  createAppTokens,
  type AppToken,
  type AppTokens,
  type AppTokensOptions,
  type GetAppTokenOptions,
} from "./app-tokens.js"

export {
  createIdentities,
  type Identities,
  type IdentitiesOptions,
  type IdentityCacheOptions,
  type ResolvedIdentity,
  type IdentityResolution,
} from "./identities.js"

export {
  createResourceServer,
  type ResourceServer,
  type ResourceServerOptions,
  type VerifiedAccessToken,
  type AuthResult,
} from "./resource-server.js"

export { BACKCHANNEL_LOGOUT_EVENT } from "./backchannel-logout.js"

export { parseDuration, type Duration } from "./duration.js"
export {
  clearCookie,
  parseCookies,
  readCookie,
  serializeCookie,
  type CookieOptions,
} from "./cookie.js"
