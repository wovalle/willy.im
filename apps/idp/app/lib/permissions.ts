import { definePermissions } from "@willyim/kit"

/**
 * IdP management permissions — what a principal may do *to an application within
 * the IdP* (distinct from an app's own product permissions, which the app
 * declares and enforces itself).
 *
 * Defined with @willyim/kit: permissions are the primitive, roles are named
 * permission bags. `admin` holds the whole catalog; `member` holds nothing by
 * role — a member's permissions are the explicit grants stored on their
 * application_member row (intersected with the catalog below).
 */
const PERMISSIONS = [
  "app:read",
  "app:update",
  "app:delete",
  "workspace:read",
  "workspace:create",
  "workspace:delete",
  "member:read",
  "member:invite",
  "member:manage",
  "apikey:read",
  "apikey:create",
  "apikey:revoke",
  // End-user API keys for the app's own API (minted/validated via the IdP).
  "userkey:read",
  "userkey:create",
  "userkey:revoke",
  "userkey:validate",
  // Linked identities: "who is <slack id> and what may they do in this app?"
  // Resolve only — linking is superadmin-only and has no app permission on
  // purpose (see db/schema.ts, linkedIdentity).
  "identity:resolve",
  "audit:read",
  "user:impersonate",
] as const

export const appRbac = definePermissions({
  permissions: PERMISSIONS,
  roles: {
    admin: PERMISSIONS,
    member: [],
  },
})

export const APP_PERMISSIONS = appRbac.permissions

export type AppPermission = (typeof APP_PERMISSIONS)[number]

/** What each one lets someone do, in the console. */
export const APP_PERMISSION_LABELS: Record<AppPermission, string> = {
  "app:read": "See the app's settings",
  "app:update": "Change the app's settings",
  "app:delete": "Delete the app",
  "workspace:read": "See workspaces",
  "workspace:create": "Add workspaces",
  "workspace:delete": "Delete workspaces",
  "member:read": "See members",
  "member:invite": "Invite members",
  "member:manage": "Change or remove members, and who is in each workspace",
  "apikey:read": "See this app's API keys",
  "apikey:create": "Create API keys",
  "apikey:revoke": "Turn off API keys for good",
  "userkey:read": "See the keys people made",
  "userkey:create": "Create keys for people",
  "userkey:revoke": "Turn off people's keys for good",
  "userkey:validate": "Check if a person's key works",
  "identity:resolve": "Look up who someone is on Slack, WhatsApp, Telegram or Discord",
  "audit:read": "See the activity",
  "user:impersonate": "Act as a member (only works for Guachi's own admins)",
}

/** What `permissionGroups` calls them, as the console says it. */
export const APP_PERMISSION_GROUPS: Record<string, string> = {
  App: "The app",
  Workspace: "Workspaces",
  Member: "Members",
  Apikey: "API keys, for programs",
  Userkey: "Keys people make for themselves",
}

export type AppRole = keyof (typeof appRbac)["roles"] & string

/** Is `value` a permission this IdP knows about? */
export function isAppPermission(value: string): value is AppPermission {
  return (APP_PERMISSIONS as readonly string[]).includes(value)
}

/** Resolve the effective permission set for a role + explicit grants. admin = all. */
export function resolvePermissions(role: AppRole, granted: string[] = []): AppPermission[] {
  // Effective = the role's bag ∪ the explicit grants (filtered to the catalog, in
  // case it shrank since the grant). admin's bag is everything, so the union is
  // the whole catalog; member's bag is empty, so it's just their grants.
  return [...new Set([...appRbac.roles[role], ...granted.filter(isAppPermission)])]
}
