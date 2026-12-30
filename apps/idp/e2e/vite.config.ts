import { cloudflare } from "@cloudflare/vite-plugin"
import { reactRouter } from "@react-router/dev/vite"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"

/**
 * The IdP as it deploys, built with test settings: its own local D1 in
 * `e2e/.state`, and emails written to the log instead of sent (APP_ENV).
 */
export default defineConfig({
  plugins: [
    cloudflare({
      viteEnvironment: { name: "ssr" },
      persistState: { path: "e2e/.state" },
      config: (worker) => {
        // Every flow comes from one address, faster than any office would.
        worker.ratelimits = []
        worker.vars = {
          ...worker.vars,
          APP_ENV: "development",
          BETTER_AUTH_URL: "http://localhost:5173",
          BETTER_AUTH_SECRET: "e2e-only-not-a-secret-e2e-only-not-a-secret",
          IDP_EXTRA_DOMAINS: "",
          ADMIN_EMAILS: "admin-es@example.com,admin-en@example.com",
          // Enough for the buttons to show; nothing here reaches Google or Discord.
          GOOGLE_CLIENT_ID: "e2e",
          GOOGLE_CLIENT_SECRET: "e2e",
          DISCORD_CLIENT_ID: "e2e",
          DISCORD_CLIENT_SECRET: "e2e",
        }
      },
    }),
    tailwindcss(),
    reactRouter(),
  ],
  resolve: { tsconfigPaths: true },
  preview: { port: 5173, strictPort: true },
})
