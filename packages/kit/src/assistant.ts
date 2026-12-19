// An assistant over the app's own tools: the caller's kit tools as AI SDK
// tools, and a fetch-style handler for one chat turn plus thread history.
//
// The app owns everything app-shaped: who the caller is, the model, the system
// prompt, where threads are stored, and which tools to hide or cap. Kit owns the
// loop: parse the turn, save it, run the model with the caller's tools, stream
// the reply as AI SDK UI messages, and save the reply even if the client leaves.
//
// `ai` is an optional peer: only this subpath imports it.

import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  createIdGenerator,
  dynamicTool,
  isStepCount,
  jsonSchema,
  streamText,
  type LanguageModel,
  type ToolSet,
  type UIMessage,
} from "ai"
import { z } from "zod"
import type { KitApp } from "./app.js"
import { tools as kitTools, type KitTool, type ToolContext } from "./tools.js"

/** What one tool result may put in the model's context, by default. */
export const MAX_OUTPUT_CHARS = 24_000

/** A thread as the client lists it. */
export type AssistantThread = { id: string; title: string | null }

/**
 * Where one caller's threads live. A store is opened per caller, so every
 * method is already scoped to them: a thread id that belongs to someone else
 * is `null`, never their messages.
 */
export interface ThreadStore {
  /** The caller's thread `id`, created with `first` as its first message when new; `null` if it is someone else's. */
  open(id: string, first: UIMessage): Promise<AssistantThread | null>
  /** The caller's thread `id`, or `null`. */
  thread(id: string): Promise<AssistantThread | null>
  /** The caller's threads, newest first. */
  list(): Promise<AssistantThread[]>
  /** A thread's messages, oldest first. */
  messages(id: string): Promise<UIMessage[]>
  /**
   * Upserts by message id, in order: a message already in this thread is
   * replaced (an approval answer rewrites the message that asked), a new one
   * appended. An id that belongs to another thread is never touched.
   */
  save(id: string, messages: UIMessage[]): Promise<void>
}

/** One turn's context for the system prompt. */
export type AssistantTurn = {
  /** Where the person is in the app (`page.path` from the client), if sent. */
  page: string | undefined
  now: Date
}

/** Who is asking, resolved per request by the app. */
export type AssistantCaller = {
  /** The kit context the tools run in: exactly what this person may call. */
  context: ToolContext
  /** Their threads. */
  store: ThreadStore
  /** The system prompt for this turn. */
  system: (turn: AssistantTurn) => string
}

export type AiToolsOptions = {
  /** Tools the assistant never sees (administration, say). */
  exclude?: (tool: KitTool) => boolean
  /**
   * Whether a tool pauses for the person's approval before it runs. Default:
   * every tool not hinted `readOnly`.
   */
  needsApproval?: (tool: KitTool) => boolean
  /** Rewrites a tool's input before the call (cap a row limit, say). */
  input?: (tool: KitTool, input: Record<string, unknown>) => Record<string, unknown>
  /** A result longer than this, as JSON, becomes a note asking for less. Default {@link MAX_OUTPUT_CHARS}. */
  maxOutputChars?: number
}

export type AssistantHandlerOptions = AiToolsOptions & {
  /** The routes' prefix. Default `/assistant`. */
  path?: string
  /** The caller, or `null` for a 401. May throw a `Response`, which is returned as is. */
  caller: (request: Request) => Promise<AssistantCaller | null>
  /** The model for this request. */
  model: LanguageModel | ((request: Request) => LanguageModel)
  /** Model steps (tool round trips) one turn may take. Default 8. */
  maxSteps?: number
  /** Called when the model stream fails; the client sees the error part. */
  onError?: (error: unknown, thread: string) => void
}

/** The default approval rule: anything that isn't read-only asks first. */
export const needsApproval = (tool: KitTool) => tool.hints?.readOnly !== true

const capOutput = (data: unknown, max: number) => {
  const text = JSON.stringify(data ?? null)
  if (text.length <= max) return data ?? null
  return {
    truncated: true,
    note: `The result was ${text.length} characters, over the ${max} the assistant reads. Ask again for less: fewer rows, a shorter period, or a limit.`,
    preview: text.slice(0, max),
  }
}

/**
 * Kit tools as AI SDK tools. A tool that needs approval pauses the turn
 * (`needsApproval`) and runs on the request that carries the person's answer,
 * in that request's context. A failure comes back as `{ error, fields? }` so
 * the model can read it and recover; it never throws into the stream.
 */
export function aiTools(list: KitTool[], options: AiToolsOptions = {}): ToolSet {
  const approve = options.needsApproval ?? needsApproval
  const max = options.maxOutputChars ?? MAX_OUTPUT_CHARS
  const set: ToolSet = {}
  for (const t of list) {
    if (options.exclude?.(t)) continue
    set[t.name] = dynamicTool({
      description: t.title && t.title !== t.description ? `${t.title}\n\n${t.description}` : t.description,
      inputSchema: jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
      needsApproval: approve(t),
      execute: async (raw) => {
        const input = (raw ?? {}) as Record<string, unknown>
        const r = await t.call(options.input ? options.input(t, input) : input)
        if (!r.ok) return { error: r.message, ...(r.fields ? { fields: r.fields } : {}) }
        return capOutput(r.data, max)
      },
    })
  }
  return set
}

const ChatBody = z.object({
  threadId: z.string().min(8).max(64),
  // Only the newest message (or the assistant message an approval answered):
  // the history comes from the store, never from the client.
  message: z.object({
    id: z.string().min(1).max(128),
    role: z.enum(["user", "assistant"]),
    parts: z.array(z.record(z.string(), z.unknown())).max(200),
  }),
  page: z.object({ path: z.string().max(500) }).optional(),
})

/** Server-minted ids for assistant messages: stores upsert by id. */
const messageId = createIdGenerator({ prefix: "msg", size: 16 })

/** Reads a stream to its end. */
async function drain(stream: ReadableStream<unknown>) {
  const reader = stream.getReader()
  while (!(await reader.read()).done) {}
}

/** The part of a Workers `ExecutionContext` the handler uses. */
export type WaitUntil = { waitUntil(promise: Promise<unknown>): void }

/**
 * A fetch-style handler for the assistant, or `null` for a request it doesn't own:
 *
 *   POST <path>/chat           { threadId, message, page? } → UI message stream (SSE)
 *   GET  <path>/threads        { threads }: the caller's, newest first
 *   GET  <path>/threads/:id    { thread, messages }
 *
 * ```ts
 * const assistant = assistantHandler(app, {
 *   model, // any AI SDK LanguageModel
 *   caller: async (request) => {
 *     const session = await sessionOf(request)
 *     if (!session) return null
 *     return { context: app.context(session.principal, null), store: threads(db, session.sub), system: () => "…" }
 *   },
 * })
 * // in fetch: const res = await assistant(request, ctx); if (res) return res
 * ```
 *
 * The server reads its own copy of the reply and saves it, so a client that
 * leaves mid-stream doesn't cut the turn short. On Workers, pass `ctx`
 * (anything with `waitUntil`) so the isolate stays up until that save.
 */
export function assistantHandler(
  app: KitApp,
  options: AssistantHandlerOptions,
): (request: Request, ctx?: WaitUntil) => Promise<Response | null> {
  const path = options.path ?? "/assistant"
  const maxSteps = options.maxSteps ?? 8
  const unauthorized = () => Response.json({ error: "Sign in to use the assistant" }, { status: 401 })
  const notFound = () => Response.json({ error: "No such thread" }, { status: 404 })

  const chat = async (request: Request, caller: AssistantCaller, ctx: WaitUntil | undefined) => {
    const parsed = ChatBody.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: "Invalid body", issues: parsed.error.issues }, { status: 400 })
    const { threadId, page } = parsed.data
    const message = parsed.data.message as unknown as UIMessage

    const thread = await caller.store.open(threadId, message)
    if (!thread) return notFound()
    // An assistant message only comes back to answer an approval on a message
    // the server sent; a new one would be the client writing the model's turn.
    if (message.role === "assistant") {
      const known = await caller.store.messages(threadId)
      if (!known.some((m) => m.id === message.id && m.role === "assistant")) {
        return Response.json({ error: "An assistant message must be one this thread already has" }, { status: 400 })
      }
    }
    await caller.store.save(threadId, [message])
    const history = await caller.store.messages(threadId)
    const tools = aiTools(kitTools(app, caller.context), options)

    const result = streamText({
      model: typeof options.model === "function" ? options.model(request) : options.model,
      system: caller.system({ page: page?.path, now: new Date() }),
      messages: await convertToModelMessages(history, { tools }),
      tools,
      stopWhen: isStepCount(maxSteps),
      onError: ({ error }) => options.onError?.(error, threadId),
    })
    // The server reads its own copy of the reply to the end and saves it from
    // there, so a client that leaves mid-stream can't cut the turn short. A
    // Worker is kept up (waitUntil) until that copy is saved.
    const [toClient, toStore] = result
      .toUIMessageStream({
        originalMessages: history,
        generateMessageId: messageId,
        onFinish: ({ messages }) => caller.store.save(threadId, messages),
      })
      .tee()
    const saved = drain(toStore).catch((error) => options.onError?.(error, threadId))
    ctx?.waitUntil(saved)
    return createUIMessageStreamResponse({ stream: toClient })
  }

  return async (request, ctx) => {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith(`${path}/`)) return null
    const rest = pathname.slice(path.length)
    const threads = /^\/threads(?:\/([^/]+))?$/.exec(rest)
    if (rest !== "/chat" && !threads) return null
    const allow = threads ? "GET" : "POST"
    if (request.method !== allow) return new Response(null, { status: 405, headers: { allow } })

    try {
      const caller = await options.caller(request)
      if (!caller) return unauthorized()
      if (!threads) return await chat(request, caller, ctx)

      const id = threads[1]
      if (!id) return Response.json({ threads: await caller.store.list() })
      const thread = await caller.store.thread(decodeURIComponent(id))
      if (!thread) return notFound()
      return Response.json({ thread, messages: await caller.store.messages(thread.id) })
    } catch (e) {
      if (e instanceof Response) return e
      throw e
    }
  }
}
