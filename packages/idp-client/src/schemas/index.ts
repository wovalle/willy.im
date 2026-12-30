/**
 * The wire shapes of the IdP management API, as zod schemas.
 *
 * One definition, two consumers: the IdP's method contracts take their input
 * and output from the `methods` table below (and kit publishes them as each
 * caller's `openapi.json`), and the SDK's `api.ts` parses responses against
 * them. Types are `z.infer`, so there is no generated `.d.ts` to drift out of
 * sync.
 *
 * The OIDC endpoints are NOT here — those are standards-defined and live in
 * `../wire.ts`, next to the code that talks to them.
 */

import { z } from "zod"

// --- Resource-scoped permissions ---
//
// A permission names a surface (`kirby:read`). A resource TYPE names a family
// of permissions over instances the app holds (`kirby:thread` over every
// conversation), and a grant is the composed string `<type>:<id>` —
// `kirby:thread:t_7f3a`. The IdP never stores the instances: it asks the app
// for them, over the `list` URL the type declares, whenever a human picks one
// or a key is minted. `grants()` is untouched — `kirby:*` and `*` cover every
// instance the same way they cover `kirby:read`.

/** A resource type name: colon-separated lowercase segments, no wildcard. */
export const RESOURCE_TYPE_RE = /^[a-z0-9_-]+(:[a-z0-9_-]+)*$/
/** An instance id: the final segment of a grant, so no colon, no `*`, no whitespace. */
export const RESOURCE_ID_RE = /^[^\s:*]+$/

/**
 * The permission the IdP's listing token carries, so an app can gate its `list`
 * endpoint with `resourceServer.authenticate(request, { permissions: [...] })`.
 * Namespaced under `idp:` so it can never collide with an app's own catalog.
 */
export const RESOURCE_LIST_PERMISSION = "idp:resources:list"

/** Lifetime of the IdP-signed token that authenticates a listing call. */
export const RESOURCE_LIST_TOKEN_TTL_S = 60

export const ResourceTypeInput = z.object({
  type: z
    .string()
    .regex(RESOURCE_TYPE_RE, "lowercase segments separated by colons, e.g. kirby:thread")
    .describe("Permission prefix a grant composes under: `kirby:thread` → `kirby:thread:<id>`"),
  label: z.string().min(1).optional().describe("Human name for one instance, shown in the console — “WhatsApp conversation”"),
  list: z
    .string()
    .url()
    .describe(
      "Absolute URL the IdP GETs to enumerate instances. Called with an IdP-signed bearer JWT (aud = this URL); must answer `ResourceListSchema`",
    ),
})
export const ResourceTypeSchema = z.object({
  type: z.string(),
  label: z.string(),
  list: z.string(),
})

/** One instance of a resource type, as the app's `list` endpoint reports it. */
export const ResourceInstanceSchema = z.object({
  id: z.string().regex(RESOURCE_ID_RE).describe("The stable, opaque id the grant will name — a handle, never an alias"),
  label: z.string().min(1).describe("What a human sees when picking it"),
  description: z.string().nullable().optional().describe("Secondary line in the picker — kind, size, last activity"),
})
/** The body an app's resource `list` endpoint must answer with. */
export const ResourceListSchema = z.object({ resources: z.array(ResourceInstanceSchema) })

/** `#rrggbb`. */
export const COLOR_RE = /^#[0-9a-f]{6}$/i

/** The most an app's logo may weigh, in characters. */
export const LOGO_MAX = 16_384

const logo = z
  .string()
  .trim()
  .max(LOGO_MAX)
  .regex(/^<(svg\s|\?xml|!--|!doctype svg)/i, "an SVG: the file itself, not its address")
  .endsWith("</svg>")
  // Without it, a browser doesn't draw the file as an image.
  .includes('xmlns="http://www.w3.org/2000/svg"')
  .refine((svg) => !/<script|\son[a-z]+\s*=|href\s*=\s*["']\s*(https?:)?\/\//i.test(svg), "an SVG with no scripts or links to other files")
  .nullable()
  .describe("The app's mark, as the text of an SVG file: light, on a transparent background, since it goes on `color`")
const color = z
  .string()
  .regex(COLOR_RE, "a color like #2447c4")
  .nullable()
  .describe("The app's door at sign-in, `#rrggbb`: dark enough to read white on it")

/** An email address, or an https page. */
export const HELP_RE = /^(https:\/\/[^\s/]+\.\S+|[^\s@/:?]+@[^\s@/?]+\.[^\s@/?]+)$/i
const help = z
  .string()
  .trim()
  .max(300)
  .regex(HELP_RE, "an email address, or a page that starts with https://")
  .nullable()
  .describe("Where the app gives help: an email address or an https page. A button at its sign-in, for whoever can't get in")

/** What people call an app at one of its addresses, when that isn't its own name. */
export const AppSiteSchema = z.object({
  host: z.string().min(1).describe("Host of one of its redirect URIs, e.g. ink.willy.im"),
  name: z.string().min(1),
  logo: z.string().nullable().default(null),
  color: color.default(null),
})
const AppSiteInput = AppSiteSchema.extend({ logo: logo.default(null) })

export const ApplicationSchema = z.object({
  clientId: z.string(),
  name: z.string().nullable(),
  logo: z.string().nullable().describe("Its mark, as the text of an SVG file"),
  color: z.string().nullable(),
  help: z.string().nullable().default(null).describe("Where it gives help: an email address or an https page"),
  sites: z.array(AppSiteSchema).describe("Its other names, by address"),
  app: z.string().nullable().describe("Application key; consumer workspace claims are filtered by this"),
  allowSignup: z.boolean().describe("Whether unknown users may sign themselves up"),
  permissions: z.array(z.string()).describe("The app's declared product-permission catalog"),
  resourceTypes: z
    .array(ResourceTypeSchema)
    .describe("Declared resource types — permission families over instances the app holds"),
  resources: z
    .array(z.string())
    .describe("Protected resource URIs (e.g. the app's MCP server) — valid `resource` audiences for access tokens"),
  redirectUris: z.array(z.string()),
  backchannelLogoutUri: z
    .string()
    .nullable()
    .describe("Where the IdP POSTs OIDC back-channel logout tokens for this app; null for none"),
  disabled: z.boolean(),
  createdAt: z.string().describe("ISO 8601 timestamp"),
})

export const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  image: z
    .string()
    .describe("Avatar URL — the user's own picture, or the blobatar the IdP renders for them"),
  emailVerified: z.boolean(),
  createdAt: z.string(),
})

export const WorkspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  applicationId: z.string().nullable(),
  createdAt: z.string(),
})

export const ApplicationListSchema = z.object({ applications: z.array(ApplicationSchema) })

/** A program people connect to the apps (Claude, Claude Code): an OAuth client that is no application. */
export const ConnectedClientSchema = z.object({
  clientId: z.string(),
  name: z.string().nullable(),
  host: z.string().nullable().describe("Where it lives, or takes its answers"),
  source: z
    .enum(["document", "registration"])
    .describe(
      "document: it says who it is with a URL, one client for everyone. registration: it registered itself, a new client per connection",
    ),
  people: z.number().describe("People with a connection that still works"),
  connections: z
    .number()
    .describe("Connections that still work: deleting the client makes each of them sign in again"),
  lastUsedAt: z.string().nullable().describe("ISO 8601: when a connection last got a token"),
  createdAt: z.string().describe("ISO 8601 timestamp"),
})
export const ConnectedClientListSchema = z.object({ clients: z.array(ConnectedClientSchema) })
export const DeleteClientsInput = z.object({ clientIds: z.array(z.string().min(1)).min(1).max(50) })
export const DeletedClientsSchema = z.object({ deleted: z.number() })

/**
 * Register an application. Superadmin only — there is no app to scope it to
 * yet, so no per-app permission could authorize it.
 */
export const CreateApplicationInput = z.object({
  name: z.string().min(1),
  app: z
    .string()
    .min(1)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "lowercase letters, numbers and dashes only")
    .describe("Stable application key — the join key for members, workspaces and keys"),
  redirectUris: z.array(z.string().min(1)).min(1),
  logo: logo.optional(),
  color: color.optional(),
  firstAdminUserId: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Who becomes the app's first IdP admin. Defaults to the calling user; null leaves the app with no members (superadmin-managed).",
    ),
})
export const ApplicationCreatedSchema = z.object({
  clientId: z.string(),
  clientSecret: z.string().describe("Plaintext client secret — shown exactly once, never stored"),
  app: z.string(),
})

/** Partial update of an application. Omitted fields are left alone. */
export const UpdateApplicationInput = z.object({
  name: z.string().min(1).optional(),
  logo: logo.optional(),
  color: color.optional(),
  help: help.optional(),
  sites: z
    .array(AppSiteInput)
    .optional()
    .describe("Replace its other names, for an app that is something else at another address"),
  redirectUris: z.array(z.string().min(1)).min(1).optional(),
  allowSignup: z.boolean().optional(),
  resources: z
    .array(z.string().url())
    .optional()
    .describe("Replace the app's protected resource URIs — absolute https, no fragment"),
  backchannelLogoutUri: z
    .string()
    .url()
    .nullable()
    .optional()
    .describe(
      "Where the IdP POSTs OIDC back-channel logout tokens (`<origin>/auth/backchannel-logout` with @willyim/idp): absolute https, no fragment. null removes it",
    ),
})

export const ClientSecretSchema = z.object({
  clientSecret: z.string().describe("Plaintext client secret — shown exactly once, never stored"),
})

/**
 * Replaces the app's product-permission catalog wholesale — both the flat
 * permissions and the resource types. Omitting `resourceTypes` clears them,
 * the same way omitting a permission removes it.
 */
export const SetAppPermissionsInput = z.object({
  permissions: z.array(z.string().min(1)),
  resourceTypes: z.array(ResourceTypeInput).default([]),
})
export const AppPermissionsSchema = z.object({
  permissions: z.array(z.string()),
  resourceTypes: z.array(ResourceTypeSchema),
})
export const UserListSchema = z.object({ users: z.array(UserSchema) })
export const WorkspaceListSchema = z.object({ workspaces: z.array(WorkspaceSchema) })

// --- Write management API (scoped-key authenticated, per-app) ---

export const RoleSchema = z.enum(["admin", "member"])

export const MemberSchema = z.object({
  userId: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  role: RoleSchema,
  permissions: z.array(z.string()),
  productPermissions: z
    .array(z.string())
    .default([])
    .describe("Grants from the app's own catalog; admins hold the whole catalog and store none"),
})
export const MemberListSchema = z.object({ members: z.array(MemberSchema) })

/** Add (existing user) or invite (new email) an app member. */
export const InviteMemberInput = z.object({
  email: z.string().trim().email(),
  role: RoleSchema.default("member"),
  permissions: z.array(z.string()).default([]),
  /**
   * Grants from the APP's catalog — `chat:respond`, `kirby_runs`,
   * `kirby:thread:t_14f451b6`. Distinct from `permissions` above, which are the
   * IdP's own management verbs. Without this an API-provisioned member is inert
   * until a human opens the console, which is the opposite of what a management
   * API is for.
   */
  productPermissions: z.array(z.string()).default([]),
})
export const InviteMemberResult = z.object({
  // "added" = existing user joined now; "invited" = pending invite emailed.
  result: z.enum(["added", "invited"]),
})

export const UpdateMemberInput = z.object({
  role: RoleSchema,
  permissions: z.array(z.string()).default([]),
  /**
   * The member's product grants, REPLACED wholesale — same verb the console
   * uses, because a merge would make "take this away" impossible to express.
   * Omit the field to leave the existing grants untouched.
   */
  productPermissions: z.array(z.string()).optional(),
})

export const CreateWorkspaceInput = z.object({
  name: z.string().min(1),
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/, "lowercase letters, numbers and dashes only"),
})
export const WorkspaceCreatedSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
})

/**
 * What a person is in one workspace. It travels in the workspaces claim
 * (`https://willy.im/workspaces[].role`); each app maps it to its own grants.
 */
export const WorkspaceRoleSchema = z.enum(["owner", "admin", "member"])

/** Put an existing IdP user in a workspace with a role, or change their role there. */
export const SetWorkspaceMemberInput = z.object({
  email: z.string().email(),
  role: WorkspaceRoleSchema.default("member"),
})
export const WorkspaceMemberSchema = z.object({
  userId: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  role: z.string(),
})
export const WorkspaceMemberListSchema = z.object({ members: z.array(WorkspaceMemberSchema) })

export const OkSchema = z.object({ ok: z.literal(true) })

// --- End-user API keys (the app's own API credentials, stored in the IdP) ---

export const UserApiKeySchema = z.object({
  id: z.string(),
  userId: z.string(),
  workspaceId: z.string().nullable(),
  name: z.string(),
  prefix: z.string().describe("Non-secret token prefix (wak_…) for display"),
  scopes: z.array(z.string()),
  delegate: z.boolean().describe("A delegating (agent) key: may act on behalf of the app's members"),
  status: z.enum(["active", "expired", "revoked"]),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
})
export const UserApiKeyListSchema = z.object({ keys: z.array(UserApiKeySchema) })

export const CreateUserApiKeyInput = z.object({
  userId: z.string().min(1),
  name: z.string().min(1),
  scopes: z
    .array(z.string())
    .default([])
    .describe(
      "Declared permissions, or `<type>:<id>` grants over a declared resource type whose instance the app currently lists",
    ),
  workspaceId: z.string().optional(),
  expiresAt: z.iso.datetime().optional().describe("ISO 8601; omit for non-expiring"),
  delegate: z
    .boolean()
    .default(false)
    .describe(
      "Mint a delegating (agent) key: validated with `onBehalfOf`, it acts as that member of the app, with the scopes both hold",
    ),
})
export const UserApiKeyCreatedSchema = z.object({
  id: z.string(),
  token: z.string().describe("Plaintext key — shown exactly once, never stored"),
  prefix: z.string(),
})

export const ValidateUserApiKeyInput = z.object({
  token: z.string().min(1),
  onBehalfOf: z
    .string()
    .min(1)
    .optional()
    .describe(
      "An IdP user id. Only a delegating key accepts it: the answer is that user, with the scopes the key and the user both hold, and `actor` names the key",
    ),
})
/** The delegating key behind an on-behalf-of validation: who really acted. */
export const UserApiKeyActorSchema = z.object({
  keyId: z.string(),
  name: z.string(),
  ownerId: z.string().describe("The IdP user who owns the key"),
})
/**
 * What a key presented to an app turned out to be. A hit names its `kind`: an
 * end-user key (`wak_`), or an app token (`wat_`) — an IdP superadmin acting in
 * this app, with `["*"]` unless the token was narrowed at mint.
 */
export const UserApiKeyValidationSchema = z.discriminatedUnion("valid", [
  z.discriminatedUnion("kind", [
    z.object({
      valid: z.literal(true),
      kind: z.literal("user"),
      keyId: z.string(),
      userId: z
        .string()
        .describe("Who the call is for: the key's owner, or the `onBehalfOf` user"),
      workspaceId: z.string().nullable(),
      scopes: z.array(z.string()),
      name: z.string(),
      delegate: z.boolean(),
      actor: UserApiKeyActorSchema.optional().describe(
        "Present on an on-behalf-of validation: the delegating key that really acted",
      ),
    }),
    z.object({
      valid: z.literal(true),
      kind: z.literal("app"),
      keyId: z.string().describe("The app token's id"),
      issuedBy: z
        .string()
        .describe("Who minted it, as a principal id: `adminkey:<id>` or `user:<id>`"),
      workspaceId: z.string().nullable().describe("The one workspace it is bound to; null for any"),
      scopes: z.array(z.string()),
      name: z.string().describe("The issuing admin key's name, or the issuing admin's email"),
    }),
  ]),
  z.object({
    valid: z.literal(false),
    reason: z.enum(["not_found", "revoked", "expired", "not_delegating", "target_not_member"]),
  }),
])

// --- App tokens (an IdP admin key, exchanged for one app's short-lived token) ---

/** An app token's lifetime, at most and by default: an hour, like a GitHub installation token. */
export const APP_TOKEN_TTL_S = 3600

export const CreateAppTokenInput = z.object({
  scopes: z
    .array(z.string())
    .optional()
    .describe(
      'Omit for `["*"]`, everything the issuer may do in the app. Otherwise `"*"`, declared permissions, or `<type>:<id>` grants over a declared resource type whose instance the app currently lists',
    ),
  workspaceId: z.string().optional().describe("Bind the token to one workspace; omit for any"),
  expiresIn: z
    .number()
    .int()
    .min(60)
    .max(APP_TOKEN_TTL_S)
    .default(APP_TOKEN_TTL_S)
    .describe("Lifetime in seconds, 60 to 3600"),
})
export const AppTokenCreatedSchema = z.object({
  id: z.string(),
  token: z.string().describe("Plaintext token (wat_…) — shown exactly once, never stored"),
  prefix: z.string(),
  scopes: z.array(z.string()),
  workspaceId: z.string().nullable(),
  expiresAt: z.string().describe("ISO 8601"),
})

// --- Linked identities (a user's ids on other systems) ---

export const LinkedIdentitySchema = z.object({
  id: z.string(),
  userId: z.string(),
  provider: z.string().describe("The other system, lowercase — slack, whatsapp, telegram"),
  externalId: z.string().describe("The id exactly as that system spells it"),
  label: z.string().nullable(),
  createdAt: z.string(),
})
export const LinkedIdentityListSchema = z.object({ identities: z.array(LinkedIdentitySchema) })

export const LinkIdentityInput = z.object({
  provider: z.string().min(1).describe("slack, whatsapp, telegram… — normalised to lowercase"),
  externalId: z.string().min(1).describe("The id as that system spells it, e.g. a Slack member id"),
  label: z.string().optional().describe("A human label for the console"),
})
export const LinkedIdentityCreatedSchema = z.object({
  id: z.string(),
  created: z.boolean().describe("false when the same pair was already this user's"),
})

export const IdentityResolutionSchema = z.union([
  z.object({
    found: z.literal(true),
    userId: z.string(),
    email: z.string(),
    name: z.string().nullable(),
    permissions: z
      .array(z.string())
      .describe("The user's product permissions for the asking app; admins get the whole catalog"),
  }),
  z.object({ found: z.literal(false) }),
])

export const AuditEntrySchema = z.object({
  id: z.number(),
  tableName: z.string(),
  operation: z.string(),
  rowId: z.string().nullable(),
  userId: z.string().nullable(),
  actor: z.string().nullable(),
  createdAt: z.string(),
})
export const AuditListSchema = z.object({ entries: z.array(AuditEntrySchema) })

// --- Scoped management API keys (drive this API for one app) ---

export const ApiKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string().describe("Non-secret token prefix (wim_…) for display"),
  permissions: z.array(z.string()).describe("IdP management permissions this key holds"),
  status: z.enum(["active", "expired", "revoked"]),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
})
export const ApiKeyListSchema = z.object({ keys: z.array(ApiKeySchema) })

export const CreateApiKeyInput = z.object({
  name: z.string().min(1),
  permissions: z
    .array(z.string().min(1))
    .describe("IdP management permissions; must be a subset of the caller's own on this app"),
  expiresAt: z.iso.datetime().optional().describe("ISO 8601; omit for non-expiring"),
})
export const ApiKeyCreatedSchema = z.object({
  id: z.string(),
  token: z.string().describe("Plaintext key — shown exactly once, never stored"),
  prefix: z.string(),
})

// --- IdP-level admin keys (superadmin over every app) ---

export const AdminKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string().describe("Non-secret token prefix (wim_…) for display"),
  status: z.enum(["active", "expired", "revoked"]),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
})
export const AdminKeyListSchema = z.object({ keys: z.array(AdminKeySchema) })

export const CreateAdminKeyInput = z.object({
  name: z.string().min(1).describe("Who holds it — one key per agent, so the audit log reads"),
  expiresAt: z.iso.datetime().optional().describe("ISO 8601; omit for non-expiring"),
})
export const AdminKeyCreatedSchema = z.object({
  id: z.string(),
  token: z.string().describe("Plaintext key — shown exactly once, never stored"),
  prefix: z.string(),
})

// --- The IdP's methods (kit): `service.method` → where it lives, input, output ---
//
// Every management capability is one semantic method the IdP serves through
// @willyim/kit. This table is the one place its wire contract is written: the
// IdP's method contracts take their `input`/`output` from it, and the SDK's
// `call()` builds the URL (`/apps/<app>/api/<name>` or `/api/<name>`) and
// parses the answer with it. `scope: "app"` methods run inside one app (the
// tenant is in the URL), `scope: "idp"` ones at the IdP level.

export const ListUserApiKeysInput = z.object({
  userId: z.string().optional().describe("Only keys owned by this user"),
  workspaceId: z.string().optional().describe("Only keys bound to this workspace"),
})
export const IdInput = z.object({ id: z.string().min(1) })

export const SetMemberAccessInput = UpdateMemberInput.extend({ userId: z.string().min(1) })
export const UserIdInput = z.object({ userId: z.string().min(1) })

export const InvitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: RoleSchema,
  permissions: z.array(z.string()),
  expiresAt: z.string(),
  createdAt: z.string(),
})
export const InvitationListSchema = z.object({ invitations: z.array(InvitationSchema) })

export const WorkspaceIdInput = z.object({ workspaceId: z.string().min(1) })
export const SetWorkspaceMemberMethodInput = SetWorkspaceMemberInput.extend({
  workspaceId: z.string().min(1),
})
export const RemoveWorkspaceMemberInput = z.object({
  workspaceId: z.string().min(1),
  userId: z.string().min(1),
})
export const WorkspacePeopleSchema = z.object({
  people: z.array(
    z.object({ email: z.string(), name: z.string().nullable(), workspace: z.string(), role: z.string() }),
  ),
})

export const ResolveIdentityInput = z.object({
  provider: z.string().min(1).describe("The other system, e.g. slack — case-insensitive"),
  externalId: z.string().min(1).describe("The id exactly as that system spells it"),
})
export const LinkIdentityMethodInput = LinkIdentityInput.extend({ userId: z.string().min(1) })
export const UnlinkIdentityInput = z.object({ userId: z.string().min(1), id: z.string().min(1) })

export const FindUserInput = z
  .object({ id: z.string().min(1).optional(), email: z.string().trim().email().optional() })
  .refine((v) => !!v.id !== !!v.email, "give exactly one of id or email")
export const FoundUserSchema = z.object({ user: UserSchema.nullable() })
export const SignedOutSchema = z.object({
  ok: z.literal(true),
  sessions: z.number().int().describe("How many IdP sessions were ended"),
})
export const ImpersonationSchema = z.object({
  setCookies: z
    .array(z.string())
    .describe("The impersonation session's Set-Cookie headers, for the admin's own browser"),
})

export const ListAuditInput = z.object({
  limit: z.number().int().min(1).max(200).default(50).describe("Newest first; 1 to 200"),
})

export type MethodDef = {
  scope: "app" | "idp"
  input: z.ZodType | undefined
  output: z.ZodType
}

export const methods = {
  "user_keys.list": { scope: "app", input: ListUserApiKeysInput, output: UserApiKeyListSchema },
  "user_keys.mint": { scope: "app", input: CreateUserApiKeyInput, output: UserApiKeyCreatedSchema },
  "user_keys.revoke": { scope: "app", input: IdInput, output: OkSchema },
  "user_keys.validate": {
    scope: "app",
    input: ValidateUserApiKeyInput,
    output: UserApiKeyValidationSchema,
  },

  "members.list": { scope: "app", input: undefined, output: MemberListSchema },
  "members.invite": { scope: "app", input: InviteMemberInput, output: InviteMemberResult },
  "members.set_access": { scope: "app", input: SetMemberAccessInput, output: OkSchema },
  "members.remove": { scope: "app", input: UserIdInput, output: OkSchema },
  "invitations.list": { scope: "app", input: undefined, output: InvitationListSchema },
  "invitations.resend": { scope: "app", input: IdInput, output: OkSchema },
  "invitations.revoke": { scope: "app", input: IdInput, output: OkSchema },

  "workspaces.list": { scope: "app", input: undefined, output: WorkspaceListSchema },
  "workspaces.create": { scope: "app", input: CreateWorkspaceInput, output: WorkspaceCreatedSchema },
  "workspaces.people": { scope: "app", input: undefined, output: WorkspacePeopleSchema },
  "workspaces.list_all": { scope: "idp", input: undefined, output: WorkspaceListSchema },
  "workspace_members.list": {
    scope: "app",
    input: WorkspaceIdInput,
    output: WorkspaceMemberListSchema,
  },
  "workspace_members.set": {
    scope: "app",
    input: SetWorkspaceMemberMethodInput,
    output: WorkspaceMemberSchema,
  },
  "workspace_members.remove": { scope: "app", input: RemoveWorkspaceMemberInput, output: OkSchema },

  "management_keys.list": { scope: "app", input: undefined, output: ApiKeyListSchema },
  "management_keys.mint": { scope: "app", input: CreateApiKeyInput, output: ApiKeyCreatedSchema },
  "management_keys.revoke": { scope: "app", input: IdInput, output: OkSchema },

  "admin_keys.list": { scope: "idp", input: undefined, output: AdminKeyListSchema },
  "admin_keys.mint": { scope: "idp", input: CreateAdminKeyInput, output: AdminKeyCreatedSchema },
  "admin_keys.revoke": { scope: "idp", input: IdInput, output: OkSchema },

  "app_tokens.mint": { scope: "app", input: CreateAppTokenInput, output: AppTokenCreatedSchema },

  "identities.resolve": {
    scope: "app",
    input: ResolveIdentityInput,
    output: IdentityResolutionSchema,
  },
  "identities.list": { scope: "idp", input: UserIdInput, output: LinkedIdentityListSchema },
  "identities.link": {
    scope: "idp",
    input: LinkIdentityMethodInput,
    output: LinkedIdentityCreatedSchema,
  },
  "identities.unlink": { scope: "idp", input: UnlinkIdentityInput, output: OkSchema },

  "applications.list": { scope: "idp", input: undefined, output: ApplicationListSchema },
  "applications.register": {
    scope: "idp",
    input: CreateApplicationInput,
    output: ApplicationCreatedSchema,
  },
  "applications.get": { scope: "app", input: undefined, output: ApplicationSchema },
  "applications.update": { scope: "app", input: UpdateApplicationInput, output: ApplicationSchema },
  "applications.delete": { scope: "app", input: undefined, output: OkSchema },
  "applications.rotate_secret": { scope: "app", input: undefined, output: ClientSecretSchema },
  "catalog.declare": { scope: "app", input: SetAppPermissionsInput, output: AppPermissionsSchema },

  "clients.list": { scope: "idp", input: undefined, output: ConnectedClientListSchema },
  "clients.delete": { scope: "idp", input: DeleteClientsInput, output: DeletedClientsSchema },

  "users.list": { scope: "idp", input: undefined, output: UserListSchema },
  "users.find": { scope: "idp", input: FindUserInput, output: FoundUserSchema },
  "users.impersonate": { scope: "app", input: UserIdInput, output: ImpersonationSchema },
  "users.sign_out_everywhere": { scope: "idp", input: UserIdInput, output: SignedOutSchema },

  "audit.list": { scope: "app", input: ListAuditInput, output: AuditListSchema },
} as const satisfies Record<string, MethodDef>

export type Methods = typeof methods
/** `"service.method"`: every method the IdP serves. */
export type MethodName = keyof Methods
