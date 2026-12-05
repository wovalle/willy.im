// Registers the IdP's own audience on each of its hosts (`<origin>/auth`) in
// `oauth_resource`, where the token endpoint looks up every `resource`.
// Applications' resources are kept by their kit methods (claims.server
// syncResources); the IdP's hosts only change with BETTER_AUTH_URL and
// IDP_EXTRA_DOMAINS in wrangler.jsonc, so the deploy runs this after
// `wrangler deploy` (.github/workflows/deploy-idp.yml, and `npm run deploy` by
// hand). Idempotent. `--local` targets the local database.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

const jsonc = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8")
// Comments out, trailing commas out: wrangler.jsonc is JSON with both.
const config = JSON.parse(
  jsonc
    .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? "")
    .replace(/,(\s*[}\]])/g, "$1"),
)
const { BETTER_AUTH_URL, IDP_EXTRA_DOMAINS = "" } = config.vars
const hosts = IDP_EXTRA_DOMAINS.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean)
const audiences = [new URL(BETTER_AUTH_URL).origin, ...hosts.map((h) => `https://${h}`)].map((o) => `${o}/auth`)

const quote = (s) => `'${s.replaceAll("'", "''")}'`
const now = Date.now()
const sql = audiences
  .map(
    (a) =>
      `INSERT INTO oauth_resource (id, identifier, name, disabled, created_at, updated_at) ` +
      `VALUES (${quote(crypto.randomUUID())}, ${quote(a)}, ${quote(a)}, 0, ${now}, ${now}) ` +
      `ON CONFLICT(identifier) DO UPDATE SET disabled = 0;`,
  )
  .join(" ")

const where = process.argv.includes("--local") ? "--local" : "--remote"
execFileSync("npx", ["wrangler", "d1", "execute", "db", where, "--command", sql], { stdio: "inherit" })
console.log(`oauth_resource: ${audiences.join(", ")}`)
