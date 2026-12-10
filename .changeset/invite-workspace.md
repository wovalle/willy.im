---
"@willyim/idp": minor
---

`members.invite` takes an optional `workspaceId` and `workspaceRole` (`owner`, `admin` or `member`, default `member`): an existing user joins that workspace at once, an invitee on the first sign-in that claims the invitation, so the workspaces claim already carries it. The workspace must belong to the app (404 otherwise) and naming one needs `member:manage`, as `workspace_members.set` does. `InvitationSchema` (what `invitations.list` returns) gains `workspaceId` and `workspaceRole`, both nullable.
