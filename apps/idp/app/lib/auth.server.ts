import { eq } from "drizzle-orm"
import { betterAuth } from "better-auth"
import { APIError, getOAuthState, isAPIError } from "better-auth/api"
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2"
import { admin } from "better-auth/plugins/admin"
import { emailOTP } from "better-auth/plugins/email-otp"
import { jwt } from "better-auth/plugins/jwt"
import { organization } from "better-auth/plugins/organization"
import { passkey } from "@better-auth/passkey"
import { oauthProvider } from "@better-auth/oauth-provider"
import { Resend } from "resend"

import * as schema from "../db/schema"
import { BRAND } from "./brand"
import { accessTokenClaimsFor, customClaimsFor, pictureClaimFor } from "./claims.server"
import { hashClientSecret } from "./client-secret.server"
import { reportError } from "./error-reporting.server"
import { googleConfigured, validateGoogleUser } from "./google.server"
import { linkVerifiedIdentity } from "./identities.server"
import { claimInvitationsForUser } from "./members.server"
import { nameStep } from "./name-step"
import { LOGIN_QUERY_HEADER, signInLinkQuery } from "./oauth-query"
import type { BaseServiceContext } from "./services"
import { sessionControl } from "./session-control.server"
import {
  SIGNUP_NOT_ALLOWED,
  SIGNUP_NOT_ALLOWED_MESSAGE,
  clientIdFromSignInRequest,
  decideSignup,
} from "./signup.server"

/**
 * Builds the sign-in email. Contains both the 6-digit code (type it) and a
 * sign-in link that carries the code (click it) — one email, both UX paths.
 */
function renderOtpEmail(link: string, otp: string) {
  return {
    subject: `${otp} is your ${BRAND} sign-in code`,
    html: `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:0 auto;padding:1.5rem;color:#0a0a0a;">
      <p>El ${BRAND} has your sign-in code:</p>
      <p style="font-size:1.75rem;font-weight:700;letter-spacing:0.25em;margin:0.5rem 0;">${otp}</p>
      <p>Or skip the typing:</p>
      <p><a href="${link.replaceAll("&", "&amp;")}" style="display:inline-block;background:#0a0a0a;color:#fafafa;padding:12px 24px;text-decoration:none;border-radius:8px;margin:8px 0;">Sign in with ${BRAND}</a></p>
      <p style="color:#666;font-size:14px;">This code expires in 10 minutes. If you didn't ask for it, ignore this email: nobody can sign in without it.</p>
    </body></html>`,
  }
}


/**
 * Builds the auth service for one request. `requestUrl` makes the IdP
 * host-aware: when the request arrives on a configured vanity domain
 * (IDP_EXTRA_DOMAINS, e.g. idp.app1.com CNAME'd here), that host becomes the
 * issuer, cookie domain, and passkey RP — first-party auth per domain. Unknown
 * hosts fall back to the canonical BETTER_AUTH_URL. Signing keys and the user
 * store are shared, so an account works on every domain; sessions and passkeys
 * are per-domain by design (no cross-domain SSO).
 */
export function createAuthService(
  context: BaseServiceContext,
  requestUrl?: string,
  options: {
    /**
     * Where work that may outlive the response goes: back-channel logout
     * deliveries. The worker passes `ctx.waitUntil`; without it the work is
     * awaited inline (tests).
     */
    waitUntil?: (promise: Promise<unknown>) => void
  } = {},
) {
  const env = context.getAppEnv()
  const isProd = env.APP_ENV === "production"
  const canonical = new URL(env.BETTER_AUTH_URL)

  const extraHosts = env.IDP_EXTRA_DOMAINS.split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
  const allowedHosts = new Set([canonical.host, ...extraHosts])

  let url = canonical
  if (requestUrl) {
    const requested = new URL(requestUrl)
    if (requested.host !== canonical.host && allowedHosts.has(requested.host.toLowerCase())) {
      // Vanity domains are always https (Cloudflare/Caddy terminate TLS).
      url = new URL(`https://${requested.host}`)
    }
  }

  // IdP-level superadmins (static allowlist). They — and only they — get the
  // Better Auth `admin` role, which is what gates impersonation. App-scoped
  // impersonation by app-admins is intentionally NOT enabled here: the admin
  // plugin's authorization is global, so granting app-admins the role would let
  // them call /auth/admin/impersonate-user directly and bypass app-scoping.
  const superadminEmails = env.ADMIN_EMAILS.split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  const isSuperadminEmail = (email?: string | null) =>
    !!email && superadminEmails.includes(email.toLowerCase())

  // In dev, trust common localhost ports so a default `npm run dev` (5173) works
  // even if BETTER_AUTH_URL points elsewhere. Prod trusts the resolved origin
  // plus every configured IdP domain (a vanity-domain login posts to itself).
  // Both halves or nothing — half-configured OAuth fails at the callback, which
  // is the worst place to find out.
  const discordConfigured = !!env.DISCORD_CLIENT_ID && !!env.DISCORD_CLIENT_SECRET

  const prodOrigins = [...new Set([url.origin, ...extraHosts.map((h) => `https://${h}`)])]
  const trustedOrigins = isProd
    ? prodOrigins
    : [...new Set([...prodOrigins, "http://localhost:5173", "http://localhost:9100"])]

  return betterAuth({
    appName: BRAND,
    basePath: "/auth",
    baseURL: url.origin,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins,
    database: drizzleAdapter(context.db, { provider: "sqlite", schema }),
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // refresh daily
    },
    // Linking a social account is proven by the signed-in session plus the
    // provider's OAuth round trip; the provider's email is irrelevant to that
    // proof. Without this, Better Auth refuses the link with `email_doesn't_match`
    // whenever someone's Discord email differs from their willy.im one — which
    // is most people. This only affects linking: sign-in with a provider still
    // matches accounts by verified email and Discord stays untrusted.
    account: {
      accountLinking: {
        allowDifferentEmails: true,
      },
    },
    // Rate limiting is keyed by client IP. Behind Cloudflare that is
    // `cf-connecting-ip`; Better Auth only looks at `x-forwarded-for` by default,
    // found nothing, and skipped limiting on every request. The counters live in
    // D1 because this service is built per request — the default in-memory store
    // would start empty every time and never limit anything.
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"],
      },
      // Back-channel logout deliveries (session-control.server.ts) run after
      // the response instead of holding up a sign-out or an admin's action.
      ...(options.waitUntil && { backgroundTasks: { handler: options.waitUntil } }),
    },
    // Off: it kept its counters in D1, a read and a write on every auth request.
    // The sign-in routes are limited in the worker instead, on rate limiting
    // bindings (lib/sign-in-limits.server.ts). Explicit, because Better Auth
    // otherwise turns it on whenever NODE_ENV is "production".
    rateLimit: { enabled: false },
    // Better Auth catches whatever an endpoint throws and answers with it: an
    // APIError's own status, or a bare 500 for anything else. Those errors never
    // escape `auth.handler`, so neither React Router nor the worker sees them —
    // this hook is the only place they can be reported. 4xx are answers (bad
    // OTP, expired code), not failures. Setting it replaces Better Auth's own
    // "ERROR [Better Auth]" line, hence the log below.
    onAPIError: {
      // Where an OAuth failure lands when it has no page of its own to go back
      // to: a sign-in that works, instead of Better Auth's stock error page.
      errorURL: `${url.origin}/login`,
      onError: (error) => {
        if (isAPIError(error) && error.statusCode < 500) return
        context.logger.error("auth.api.error", {
          error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        })
        reportError(error, "better-auth")
      },
    },
    user: { validateUserInfo: validateGoogleUser },
    databaseHooks: {
      // The `allow_signup` gate. This is the only place a willy.im account comes
      // into existence, so it is the only place the per-app open-signup flag can
      // be enforced (see signup.server.ts for the exact semantics). Throwing here
      // aborts before the user row is written — no orphan account.
      user: {
        create: {
          before: async (user, endpoint) => {
            const clientId = clientIdFromSignInRequest({
              body: endpoint?.body,
              query: endpoint?.query,
              url: endpoint?.request?.url,
              oauthContext: (await getOAuthState())?.serverContext,
            })
            const decision = await decideSignup(context, { clientId, email: user.email })
            if (!decision.allowed) {
              context.logger.warn("signup.rejected", { app: decision.app, email: user.email })
              throw new APIError("FORBIDDEN", { code: SIGNUP_NOT_ALLOWED, message: SIGNUP_NOT_ALLOWED_MESSAGE })
            }
          },
        },
      },
      // On every new session, claim any pending app invitations addressed to the
      // signed-in user's (verified) email — INVITED → MEMBER. Runs regardless of
      // entry path (console or OAuth), so membership exists before id_token claims
      // resolve. Best-effort: a failure here must not block sign-in.
      // A social account was just attached to a user. For Discord that is the
      // ONLY moment we learn their snowflake, and it is the moment it is proven
      // — so it is where the linked_identity row is written. Everything that
      // asks "who is discord:<id>?" (resolveIdentity, and therefore bender)
      // reads linked_identity and knows nothing about Better Auth's `account`
      // table; keeping one source of truth for resolution is why this mirrors
      // rather than teaching the resolver a second place to look.
      //
      // Best-effort, like the invitation claim below: a failure here must not
      // break the OAuth callback and strand the user on an error page. The link
      // page re-reads the real state on load, so a miss shows up as "not linked"
      // and a retry fixes it.
      account: {
        create: {
          after: async (account) => {
            if (account.providerId !== "discord") return
            try {
              const result = await linkVerifiedIdentity(context, {
                userId: account.userId,
                provider: "discord",
                externalId: account.accountId,
                label: "discord (self-linked)",
              })
              if ("error" in result) {
                context.logger.warn("identity.link_failed", {
                  userId: account.userId,
                  provider: "discord",
                  reason: result.error,
                })
                return
              }
              context.logger.info("identity.linked", {
                userId: account.userId,
                provider: "discord",
                created: result.created,
              })
            } catch (err) {
              context.logger.warn("identity.link_errored", {
                userId: account.userId,
                provider: "discord",
                error: err instanceof Error ? err.message : String(err),
              })
            }
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            try {
              const [u] = await context.db
                .select({ id: schema.user.id, email: schema.user.email, role: schema.user.role })
                .from(schema.user)
                .where(eq(schema.user.id, session.userId))
                .limit(1)
              if (u) {
                await claimInvitationsForUser(context, u)
                // Keep the Better Auth admin role in sync with the superadmin
                // allowlist — idempotent, so existing admins are backfilled on
                // their next sign-in (and a removed email loses the role).
                const shouldBeAdmin = isSuperadminEmail(u.email)
                if (shouldBeAdmin && u.role !== "admin") {
                  await context.db
                    .update(schema.user)
                    .set({ role: "admin" })
                    .where(eq(schema.user.id, u.id))
                } else if (!shouldBeAdmin && u.role === "admin") {
                  await context.db
                    .update(schema.user)
                    .set({ role: null })
                    .where(eq(schema.user.id, u.id))
                }
              }
            } catch (err) {
              context.logger.warn("invites.claim_failed", {
                userId: session.userId,
                error: err instanceof Error ? err.message : String(err),
              })
            }
          },
        },
      },
    },
    // Google signs people in and up: a new account goes through the
    // `allow_signup` gate above like any other, and an existing one is matched
    // by email only when Google runs that mailbox (google.server.ts).
    // `select_account` because browsers hold several Google accounts, and the
    // wrong one means a second account here.
    //
    // Discord, and only for LINKING. `disableSignUp` is the load-bearing option:
    // without it, "Login with Discord" would mint a willy.im account for any
    // Discord user who found the endpoint, with an email Discord may not have
    // verified. With it, Discord can only ever attach to an account that already
    // exists.
    //
    // Better Auth always requests `identify email` for Discord; `identify` here
    // just restates it. We use the snowflake and nothing else. The email is
    // fetched only because Better Auth refuses to link an untrusted provider
    // whose email is unverified; it is never compared to the willy.im one
    // (`allowDifferentEmails` above). No guilds, no presence.
    //
    // Absent config ⇒ no provider. /link/discord renders the reason instead of
    // Better Auth 500ing on a missing secret.
    socialProviders: {
      ...(googleConfigured(env) && {
        google: {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET!,
          prompt: "select_account",
        },
      }),
      ...(discordConfigured && {
        discord: {
          clientId: env.DISCORD_CLIENT_ID!,
          clientSecret: env.DISCORD_CLIENT_SECRET!,
          scope: ["identify"],
          disableSignUp: true,
        },
      }),
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 60 * 10,
        async sendVerificationOTP({ email, otp }, ctx) {
          // What /login had on its URL, so the link ends where the code would.
          // Only ever a query on our own page, which checks it like /login does.
          const pageQuery = ctx?.headers?.get(LOGIN_QUERY_HEADER)
          const link = `${url.origin}/login/verify?${signInLinkQuery({ email, code: otp, pageQuery })}`
          const { subject, html } = renderOtpEmail(link, otp)

          if (!isProd || !env.RESEND_TOKEN) {
            context.logger.info(`[auth] OTP for ${email}: ${otp}`)
            context.logger.info(`[auth] sign-in link: ${link}`)
            return
          }

          const resend = new Resend(env.RESEND_TOKEN)
          await resend.emails.send({ from: env.EMAIL_FROM, to: email, subject, html })
        },
      }),
      passkey({
        rpName: BRAND,
        rpID: url.hostname,
        origin: url.origin,
      }),
      // Workspaces = organizations, each scoped to one application via
      // applicationId. Membership + roles + invitations come for free; consumer
      // apps map roles -> permissions locally via packages/rbac.
      //
      // Workspaces are created and populated through our own kit methods
      // (services/workspaces.ts: `workspace:create` / `member:manage`), which
      // insert the rows directly. Better Auth's own organization endpoints are
      // NOT a second, weaker door: left open, `allowUserToCreateOrganization`
      // would let any signed-in user POST /auth/organization/create with an
      // arbitrary `applicationId` and become `owner` of a workspace in any app
      // (surfaced in that app's workspaces claim), bypassing the permission the
      // kit methods require. So creation is disabled here, and `applicationId`
      // is server-set only (`input: false`) — a client can neither create an
      // organization nor choose or move its tenant.
      organization({
        allowUserToCreateOrganization: false,
        schema: {
          organization: {
            additionalFields: {
              applicationId: { type: "string", required: false, input: false },
            },
          },
        },
      }),
      // OIDC signing keys for id_tokens issued by the OAuth provider.
      jwt(),
      // Turns willy.im into an OAuth 2.1 / OIDC provider so other apps can
      // "Login with willy.im". Login + consent are handled by our own pages.
      oauthProvider({
        loginPage: "/login",
        consentPage: "/consent",
        signup: { shouldRedirect: nameStep },
        // Same hasher the plugin's "hashed" default uses (SHA-256 -> base64url,
        // no padding) — but ours, so our direct client inserts and the plugin's
        // own writes/verifies can never drift apart. `verify` is omitted on
        // purpose: the plugin then hashes-and-constant-time-compares.
        storeClientSecret: { hash: hashClientSecret },
        // Each OAuth client is tagged with metadata.app (its application key).
        // We surface only that application's workspaces + roles as a claim.
        customIdTokenClaims: async ({ user, metadata }) => ({
          // Guaranteed, so no consumer needs an avatar fallback of its own.
          ...pictureClaimFor(user, url.origin),
          ...(await customClaimsFor(context.db, user.id, metadata)),
        }),
        // ── MCP / resource servers ──────────────────────────────────────────
        // An MCP client (Claude, Claude Code, …) discovers this server from the
        // resource's protected-resource metadata, registers itself (RFC 7591,
        // anonymously — it is a public client with PKCE), and asks for a token
        // with `resource=<the MCP url>` (RFC 8707). The plugin then mints a JWT
        // access token with that audience, and the claims below stamp the
        // user's permissions FOR THE APP THAT OWNS THE RESOURCE on it — so the
        // resource server verifies one signature and reads one claim.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultScopes: ["openid", "profile", "email", "offline_access"],
        // The audiences a token may be minted for are the enabled rows of
        // `oauth_resource`, which claims.server syncResources keeps: the IdP
        // itself on each host, plus every resource an application declares.
        // Not listed here, or the plugin would read each one from D1 every
        // time this (per-request) instance is built.
        // Any client may ask for any registered resource — the claims below are
        // what scope a token to the app that owns it, not a per-client link.
        enforcePerClientResources: false,
        customAccessTokenClaims: ({ user, scopes, resources, metadata }) =>
          user ? accessTokenClaimsFor(context.db, user, scopes, resources, metadata) : {},
        // Same claims on /userinfo, so apps that refresh server-side (or skip
        // id_token parsing) still see workspaces/permissions and — crucially —
        // a LIVE `act` claim while an admin is impersonating the user, letting
        // them tag audit logs per-request. The hook has no client metadata, so
        // resolve the client from the access token's client_id/azp/aud.
        customUserInfoClaims: async ({ user, jwt }) => {
          // Independent of the client — every early return below still carries it.
          const picture = pictureClaimFor(user, url.origin)
          const raw = jwt.client_id ?? jwt.azp ?? jwt.aud
          const clientId = Array.isArray(raw) ? raw[0] : raw
          if (typeof clientId !== "string" || !clientId) return picture
          const [client] = await context.db
            .select({ metadata: schema.oauthClient.metadata })
            .from(schema.oauthClient)
            .where(eq(schema.oauthClient.clientId, clientId))
            .limit(1)
          if (!client) return picture
          let metadata: unknown = client.metadata
          if (typeof metadata === "string") {
            try {
              metadata = JSON.parse(metadata)
            } catch {
              return picture
            }
          }
          return { ...picture, ...(await customClaimsFor(context.db, user.id, metadata)) }
        },
      }),
      // Impersonation. Only users with the `admin` role (= superadmin allowlist,
      // synced above) may impersonate; impersonation sessions last 1h. App-scoped
      // impersonation by app-admins is enforced in our own route, not here.
      admin({ impersonationSessionDuration: 60 * 60 }),
      // Ending a user's sessions from a kit method, and back-channel logout
      // for an app someone was removed from. See session-control.server.ts.
      sessionControl(context.logger),
    ],
  })
}

export type AuthService = ReturnType<typeof createAuthService>
export type User = AuthService["$Infer"]["Session"]["user"]
export type Session = AuthService["$Infer"]["Session"]["session"]
