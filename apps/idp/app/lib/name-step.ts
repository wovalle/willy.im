/** Where someone without a name is asked for one, mid sign-in. */
export const NAME_PAGE = "/name"

/** Longest name the forms accept. */
export const NAME_MAX_LENGTH = 100

/**
 * Signing in takes an email code or a passkey, so nothing in it ever says who
 * the person is. The oauth-provider asks this on every authorize, after login
 * and before consent: the page to send them to first, or false to carry on.
 *
 * Returned per request rather than set as the plugin's `signup.page`, which
 * would also take over `prompt=create` and send signed-out people here.
 */
export function nameStep(input: {
  user: { name?: string | null }
  session: Record<string, unknown>
}): string | false {
  // The admin is acting as this person, not introducing them.
  if (input.session.impersonatedBy) return false
  return input.user.name?.trim() ? false : NAME_PAGE
}
