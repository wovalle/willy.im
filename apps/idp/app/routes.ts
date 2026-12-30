import { type RouteConfig, index, route } from "@react-router/dev/routes"

export default [
  route("login", "routes/login.tsx"),
  route("login/verify", "routes/login.verify.tsx"),
  route("invite/accept", "routes/invite.accept.tsx"),
  // Whoever invited someone sends them a new one, when theirs expired.
  route("invite/renew/:id", "routes/invite.renew.tsx"),
  // Self-service identity linking. Public entry point (it bounces to /login),
  // because the whole point is that bender can hand the URL to someone it does
  // not know yet.
  route("link/discord", "routes/link.discord.tsx"),
  route("impersonation/stop", "routes/impersonation.stop.ts"),
  // Into an app by a new sign-in, when its request is gone.
  route("continue", "routes/continue.ts"),
  route("consent", "routes/consent.tsx"),
  // Asked once, between signing in and consent, of whoever has no name yet.
  route("name", "routes/name.tsx"),
  // The apps someone can enter, for whoever came to none.
  route("apps", "routes/my-apps.tsx"),
  route("auth/*", "routes/auth/auth.$.ts"),

  // Every user's avatar, seeded on their id. Public and database-free — see the
  // route. This is what the `picture` claim points at when nobody uploaded one.
  route("avatar/:seed", "routes/avatar.$seed.ts"),

  // An app's icon as a PNG, for the emails: mail apps drop SVG.
  route("icon/:clientId/logo.png", "routes/icon.ts"),

  // RFC 8414 root-level metadata (issuer path suffixed), proxied to basePath.
  route(".well-known/oauth-authorization-server/auth", "routes/well-known/oauth-as.ts"),
  route(".well-known/openid-configuration/auth", "routes/well-known/openid.ts"),

  // Authenticated console at the root. Admins see Applications + Users;
  // everyone else is sent to /apps, and gets Account. Logged-out visitors are redirected to /login.
  route("", "routes/app/layout.tsx", [
    index("routes/app/applications.tsx"),
    route("apps/:clientId", "routes/app/app-detail.tsx"),
    // JSON: the instances of one declared resource type, read live from the app.
    // Backs the console's per-instance grant picker.
    route("apps/:clientId/resources", "routes/app/app-resources.ts"),
    route("users", "routes/app/users.tsx"),
    route("users/:userId", "routes/app/user-detail.tsx"),
    route("account", "routes/app/account.tsx"),
  ]),

  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig
