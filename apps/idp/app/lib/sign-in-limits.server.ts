import { rateLimit, type Limiter } from "@willyim/kit"

/**
 * Limits on signing in with an emailed code, in front of Better Auth (whose own
 * limiter is off: it kept its counters in D1). A send is a real email, through
 * Resend, to a real inbox; a verify is a guess at a 6-digit code. Two Workers
 * Rate Limiting bindings (wrangler.jsonc), counted per Cloudflare location, so
 * approximate on purpose:
 *
 *   - SIGN_IN_EMAIL_LIMIT: codes sent to one address. A person asks for one,
 *     maybe a resend; a loop aimed at someone's inbox is refused.
 *   - SIGN_IN_IP_LIMIT: sends, verifies and trips to Google from one connecting
 *     IP, 30 a minute: a whole office behind one address signing in at nine still
 *     fits, a script guessing codes doesn't (each code dies after 3 guesses).
 *
 * The worker runs this for every host, so vanity domains are covered too.
 * Without the bindings (tests, `npm run dev`) nothing is limited.
 */
export type SignInLimiters = {
  SIGN_IN_EMAIL_LIMIT?: Limiter
  SIGN_IN_IP_LIMIT?: Limiter
}

/** Better Auth endpoints that send a code; the body names the address. */
const SENDS = new Set(["/auth/email-otp/send-verification-otp"])
/** Better Auth endpoints that check a code, or leave for Google (a row in D1 each time). */
const ATTEMPTS = new Set([
  "/auth/sign-in/social",
  "/auth/sign-in/email-otp",
  "/auth/email-otp/check-verification-otp",
  "/auth/email-otp/verify-email",
])

/** The 429 to answer with instead of Better Auth, or null to go on. */
export async function signInRateLimited(
  request: Request,
  limiters: SignInLimiters,
): Promise<Response | null> {
  if (request.method !== "POST") return null
  const path = new URL(request.url).pathname
  const sends = SENDS.has(path)
  if (!sends && !ATTEMPTS.has(path)) return null

  if (limiters.SIGN_IN_IP_LIMIT) {
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown"
    const limited = await rateLimit(limiters.SIGN_IN_IP_LIMIT, `ip:${ip}`, "sign-in")
    if (limited) return limited
  }
  const email = sends ? await emailIn(request) : undefined
  if (email && limiters.SIGN_IN_EMAIL_LIMIT)
    return rateLimit(limiters.SIGN_IN_EMAIL_LIMIT, `email:${email}`, "sign-in codes for this address")
  return null
}

async function emailIn(request: Request): Promise<string | undefined> {
  try {
    const body: unknown = await request.clone().json()
    if (body && typeof body === "object" && "email" in body && typeof body.email === "string")
      return body.email.trim().toLowerCase()
  } catch {
    // Not JSON: Better Auth refuses it on its own.
  }
  return undefined
}
