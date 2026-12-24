// Changes an app's name, logo or color at its door, from the workflow of the same
// name (.github/workflows/set-app-look.yml). What to change comes in the environment:
// APP, and HOST, NAME, LOGO and COLOR when given. `--local` targets the local database.
import { execFileSync } from "node:child_process"

import { lookSql } from "./look-sql.mjs"

const given = (name) => process.env[name]?.trim() || undefined
const app = given("APP")
const host = given("HOST")

const sql = lookSql({ app, host, name: given("NAME"), logo: given("LOGO"), color: given("COLOR") }).join("\n")
const where = process.argv.includes("--local") ? "--local" : "--remote"
const output = execFileSync("npx", ["wrangler", "d1", "execute", "db", where, "--json", "--command", sql], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
})
const [{ results }] = JSON.parse(output)
if (results.length !== 1) throw new Error(`No application ${app}${host ? ` with another name at ${host}` : ""}.`)
console.log(`${host ?? app} has its new look`)
