// Compile-time only: `@willyim/kit/assistant` resolves through the package's exports.
import { createApp, type ToolContext } from "@willyim/kit"
import { aiTools, assistantHandler, needsApproval, type ThreadStore } from "@willyim/kit/assistant"
import type { LanguageModel } from "ai"

declare const app: ReturnType<typeof createApp>
declare const context: ToolContext
declare const store: ThreadStore
declare const model: LanguageModel

const handle = assistantHandler(app, {
  model,
  exclude: (t) => t.name.startsWith("admin_"),
  caller: async () => ({ context, store, system: ({ page, now }) => `${page ?? ""} ${now.toISOString()}` }),
})
// A Workers ExecutionContext is enough for the second argument.
declare const executionCtx: { waitUntil(p: Promise<unknown>): void; passThroughOnException(): void }
export const res: Promise<Response | null> = handle(new Request("https://x/assistant/threads"), executionCtx)
export const approve: boolean = needsApproval({ hints: { readOnly: true } } as never)
export const set = aiTools([], { maxOutputChars: 1000 })
// @ts-expect-error the caller must resolve a store
assistantHandler(app, { model, caller: async () => ({ context, system: () => "" }) })

// `@willyim/kit/assistant/drizzle`: the tables and store resolve, and the store is a ThreadStore.
import { assistantTables, drizzleThreadStore } from "@willyim/kit/assistant/drizzle"
import type { DrizzleD1Database } from "drizzle-orm/d1"
declare const d1: DrizzleD1Database
const tables = assistantTables()
export const d1Store: ThreadStore = drizzleThreadStore(d1, tables, { owner: "user:1", scope: null })
export const threadRow: { id: string; owner: string; scope: string | null } = {} as typeof tables.assistantThreads.$inferSelect
