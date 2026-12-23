import { defineConfig, devices } from "@playwright/test"

import type { Options } from "./fixtures"

/** `npm run e2e` builds the IdP and fills its database first (package.json). */
export default defineConfig<Options>({
  outputDir: "results",
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { ...devices["Pixel 7"], baseURL: "http://localhost:5173", trace: "retain-on-failure" },
  projects: [
    { name: "es", use: { lang: "es", locale: "es-DO" } },
    { name: "en", use: { lang: "en", locale: "en-US" } },
  ],
  webServer: [
    {
      // The emails are read from this log (fixtures.ts).
      command: "vite preview --config e2e/vite.config.ts > e2e/.state/server.log 2>&1",
      cwd: "..",
      url: "http://localhost:5173/login",
    },
    { command: "node apps.mjs", url: "http://127.0.0.1:4100" },
  ],
})
