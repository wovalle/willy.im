import { createAuthClient } from "better-auth/client"
import { emailOTPClient } from "better-auth/client/plugins"
import { passkeyClient } from "@better-auth/passkey/client"
import { oauthProviderClient } from "@better-auth/oauth-provider/client"

export const authClient = createAuthClient({
  basePath: "/auth",
  // Better Auth would follow the `url` of an answer by itself, and the pages do
  // too: the app's callback was then loaded twice, and the second time its code
  // was already spent. The page that asked decides where to go.
  disableDefaultFetchPlugins: true,
  // oauthProviderClient auto-carries the signed authorize query through sign-in
  // and exposes oauth2.consent for the consent page.
  plugins: [emailOTPClient(), passkeyClient(), oauthProviderClient()],
})
