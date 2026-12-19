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
