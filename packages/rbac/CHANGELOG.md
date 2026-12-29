# @willyim/rbac

## 0.4.21

### Patch Changes

- Updated dependencies [68624ea]
  - @willyim/kit@0.22.0

## 0.4.20

### Patch Changes

- Updated dependencies [d02efc0]
- Updated dependencies [5d63276]
  - @willyim/kit@0.21.0

## 0.4.19

### Patch Changes

- Updated dependencies [73c9059]
  - @willyim/kit@0.20.0

## 0.4.18

### Patch Changes

- Updated dependencies [18d3127]
  - @willyim/kit@0.19.0

## 0.4.17

### Patch Changes

- Updated dependencies [f5ece7a]
  - @willyim/kit@0.18.0

## 0.4.16

### Patch Changes

- Updated dependencies [cb859d3]
  - @willyim/kit@0.17.0

## 0.4.15

### Patch Changes

- Updated dependencies [b2dfe1d]
  - @willyim/kit@0.16.0

## 0.4.14

### Patch Changes

- Updated dependencies [513b71b]
  - @willyim/kit@0.15.0

## 0.4.13

### Patch Changes

- Updated dependencies [d04c129]
  - @willyim/kit@0.14.0

## 0.4.12

### Patch Changes

- Updated dependencies [fc9f281]
  - @willyim/kit@0.13.0

## 0.4.11

### Patch Changes

- Updated dependencies [15d40fc]
- Updated dependencies [b79e50a]
  - @willyim/kit@0.12.0

## 0.4.10

### Patch Changes

- Updated dependencies [899280c]
- Updated dependencies [9f9ba70]
  - @willyim/kit@0.11.0

## 0.4.9

### Patch Changes

- Updated dependencies [a9021ef]
  - @willyim/kit@0.10.0

## 0.4.8

### Patch Changes

- Updated dependencies [5c9ad8c]
  - @willyim/kit@0.9.0

## 0.4.7

### Patch Changes

- Updated dependencies [54aa038]
- Updated dependencies [3eeab02]
- Updated dependencies [d7d97d9]
  - @willyim/kit@0.8.0

## 0.4.6

### Patch Changes

- Updated dependencies [baca78d]
- Updated dependencies [0e51f09]
  - @willyim/kit@0.7.0

## 0.4.5

### Patch Changes

- Updated dependencies [1c322f5]
- Updated dependencies [1c322f5]
- Updated dependencies [1c322f5]
  - @willyim/kit@0.6.0

## 0.4.4

### Patch Changes

- Updated dependencies [e4b02ee]
  - @willyim/kit@0.5.0

## 0.4.3

### Patch Changes

- Updated dependencies [662ebee]
  - @willyim/kit@0.4.0

## 0.4.2

### Patch Changes

- Updated dependencies [73d1a58]
  - @willyim/kit@0.3.0

## 0.4.1

### Patch Changes

- 19ef601: Multi-tenancy is first-class. Breaking:
  - `createApp` takes `auth` (your `definePermissions` result). `app.context(principal, tenantId, ...args)` is the only way to build a context: kit resolves `ctx.caller` from a `Principal` (`{ id, grants, memberships: [{ tenantId, grants }], actor? }`) and adds `ctx.tenantId` and `ctx.actor`. In a tenant the caller holds membership ∪ global grants, with no tenant only global ones; a tenant the principal has nothing in is a 404. A `null` principal is anonymous.
  - The `context` builder receives `{ principal, tenantId, caller, actor }` before your own arguments and must not return `caller`, `tenantId` or `actor`. `Register` gains `auth: typeof auth`.
  - Removed: `system` / `app.systemContext` (use a principal holding `["*"]`), `auth.createChecker` and `CheckerOptions` (expand roles with `auth.roles[role]`).
  - `caller.require(...grants)` takes any grant (wildcards, instances) and ANDs them, via the new `auth.covers(held, wanted)`. New `auth.parseGrants(strings)` validates grants from outside. `permission: "*"` marks superadmin-only methods.
  - New types: `Grant` and `Principal` (typed from the registered catalog), `Caller`, `ContextInput`, `Access`, `Resource`.

  Migrating: build a `Principal` per request, pick the tenant at the surface and call `app.context(principal, tenantId)`; delete custom caller types; scope policies by `caller.tenantId`; replace `systemContext` with a system principal and raw superadmin checks with `permission: "*"`.

  `@willyim/rbac` no longer re-exports `CheckerOptions`.

- Updated dependencies [19ef601]
- Updated dependencies [19ef601]
  - @willyim/kit@0.2.0

## 0.4.0

### Minor Changes

- 07352da: First release of `@willyim/kit`: typed methods with contracts (`summary`, `description`, `permission`, `input`, `output`, `when`, `hints`, `name`), served to the UI, an HTTP API with OpenAPI and `llms.txt`, MCP (`@willyim/kit/mcp`) and any agent runtime (`tools(app, ctx)`), with an `onCall` hook, `kitImage` outputs and `discovery: { anonymous: "all" | "none", auth? }` (closed discovery tells unauthenticated callers how to log in). It absorbs `@willyim/rbac` (now with `"*"` superadmin and instance grants for declared `resources`) and re-exports `@willyim/idp` as `@willyim/kit/idp`.

  `@willyim/rbac` is deprecated: this release only re-exports `@willyim/kit`.

### Patch Changes

- Updated dependencies [07352da]
  - @willyim/kit@0.1.0
