import { getOAuthState } from "better-auth/api"
import type { BetterAuthOptions } from "better-auth"

import type { AppEnv } from "./env"

type ValidateUserInfo = NonNullable<NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]>

/** Both keys or no Google: half-configured OAuth only fails at the callback. */
export const googleConfigured = (env: AppEnv) => !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET

/** What /login shows when Google can't vouch for the address (lib/login-copy.ts). */
export const GOOGLE_EMAIL_UNCONFIRMED = "google_email_unconfirmed"

/**
 * Whether Google itself runs the mailbox: a Gmail address, or a Workspace
 * domain (`hd`). A Google account can also be opened with any other address,
 * checked once and never again, so for those `email_verified` doesn't say who
 * owns the address today.
 * https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
 */
export function googleRunsMailbox(profile: Record<string, unknown> | undefined): boolean {
  if (profile?.email_verified !== true || typeof profile.email !== "string") return false
  return profile.email.toLowerCase().endsWith("@gmail.com") || !!profile.hd
}

/**
 * Google opens an account by email only when Google runs that mailbox. An
 * account here is what every app trusts, so the email has to be proven: the
 * rest sign in with an emailed code once and connect Google from /account.
 *
 * Not asked of someone who is already connected (Google's own id matched), or
 * who is connecting while signed in (the session is the proof).
 */
export const validateGoogleUser: ValidateUserInfo = async ({ source }) => {
  if (source.oauth?.providerId !== "google" || source.action === "sign-in") return
  if (googleRunsMailbox(source.oauth.profile)) return
  if (source.action === "link-account" && (await getOAuthState())?.link) return
  return { error: GOOGLE_EMAIL_UNCONFIRMED }
}
