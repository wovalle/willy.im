import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

// Optional peers stay behind their subpath: an app that imports only
// `@willyim/kit` must not need `ai` (or the MCP SDK) installed. Walks the
// source import graph from the root entry.

const src = join(dirname(fileURLToPath(import.meta.url)), "../src")

function reachable(entry: string) {
  const seen = new Set<string>()
  const packages = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const code = readFileSync(file, "utf8")
    // Type-only imports vanish at build time.
    for (const m of code.matchAll(/^(?:import|export)\s+(?!type\s)[^;]*?from\s+"([^"]+)"/gms)) {
      const spec = m[1]!
      if (spec.startsWith(".")) visit(join(dirname(file), spec.replace(/\.js$/, ".ts")))
      else packages.add(spec)
    }
  }
  visit(join(src, entry))
  return packages
}

test("the root entry never imports ai or the MCP SDK", () => {
  const packages = [...reachable("index.ts")]
  expect(packages.filter((p) => p === "ai" || p.startsWith("ai/"))).toEqual([])
  expect(packages.filter((p) => p.startsWith("@modelcontextprotocol/"))).toEqual([])
})

test("the assistant subpath is where ai comes in", () => {
  expect(reachable("assistant.ts").has("ai")).toBe(true)
})

test("files need drizzle only where their store is", () => {
  const drizzle = (entry: string) => [...reachable(entry)].some((p) => p.startsWith("drizzle-orm"))
  expect(drizzle("files.ts")).toBe(false)
  expect(drizzle("files/postgres.ts")).toBe(true)
  expect(drizzle("files/d1.ts")).toBe(true)
})
