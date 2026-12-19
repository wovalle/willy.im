import { useChat } from "@ai-sdk/react"
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type UIMessage,
} from "ai"
import { ArrowUpIcon, CheckIcon, LoaderIcon, PlusIcon, SquareIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react"
import { Streamdown } from "streamdown"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

// The chat for a kit app's assistant (`assistantHandler` from
// `@willyim/kit/assistant`). The server keeps the thread: the panel sends
// only the newest message, or the assistant message an approval answered,
// and loads the history when it opens.

export type AssistantLabels = {
  title: string
  newChat: string
  placeholder: string
  send: string
  stop: string
  empty: string
  error: string
  approve: string
  deny: string
  approveTitle: (tool: string) => string
  ran: (tool: string) => string
  running: (tool: string) => string
  failed: (tool: string) => string
  denied: (tool: string) => string
}

export const defaultAssistantLabels: AssistantLabels = {
  title: "Assistant",
  newChat: "New chat",
  placeholder: "Ask anything…",
  send: "Send",
  stop: "Stop",
  empty: "Ask anything. It answers from your data.",
  error: "Something went wrong. Try again.",
  approve: "Approve",
  deny: "Deny",
  approveTitle: (tool) => `Run ${tool}?`,
  ran: (tool) => `Ran ${tool}`,
  running: (tool) => `Running ${tool}…`,
  failed: (tool) => `${tool} failed`,
  denied: (tool) => `Skipped ${tool}`,
}

export type AssistantPanelProps = {
  /** The handler's path prefix. Default `/assistant`. */
  api?: string
  /**
   * The localStorage key for the open thread. Key it by whatever scopes the
   * data (a project, a workspace) so switching starts that scope's thread.
   */
  threadKey?: string
  /** Where the person is, sent with each turn. Default: the URL path. */
  page?: () => string
  /** Prompts shown on an empty thread. */
  suggestions?: string[]
  labels?: Partial<AssistantLabels>
  className?: string
}

type ToolPart = Extract<UIMessage["parts"][number], { type: "dynamic-tool" }>

/** `analytics_query` → `analytics query`: tool names read as words. */
const toolLabel = (name: string) => name.replace(/_/g, " ")

const newThreadId = () => `thread_${crypto.randomUUID()}`

function storedThreadId(key: string) {
  const found = localStorage.getItem(key)
  if (found) return found
  const id = newThreadId()
  localStorage.setItem(key, id)
  return id
}

function ToolCall({
  part,
  labels: t,
  onAnswer,
}: {
  part: ToolPart
  labels: AssistantLabels
  onAnswer: (id: string, approved: boolean) => void
}) {
  const name = toolLabel(part.toolName)

  if (part.state === "approval-requested") {
    return (
      <div className="rounded-lg border bg-muted/40 p-3 text-sm">
        <p className="font-medium">{t.approveTitle(name)}</p>
        <pre className="mt-2 max-h-40 overflow-auto rounded bg-background p-2 text-xs">
          {JSON.stringify(part.input, null, 2)}
        </pre>
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={() => onAnswer(part.approval.id, true)}>
            <CheckIcon className="size-4" /> {t.approve}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onAnswer(part.approval.id, false)}>
            <XIcon className="size-4" /> {t.deny}
          </Button>
        </div>
      </div>
    )
  }

  const denied =
    part.state === "output-denied" || (part.state === "approval-responded" && !part.approval.approved)
  const label =
    part.state === "output-available"
      ? t.ran(name)
      : part.state === "output-error"
        ? t.failed(name)
        : denied
          ? t.denied(name)
          : t.running(name)
  const busy = part.state === "input-streaming" || part.state === "input-available"

  return (
    <details className="group text-xs text-muted-foreground">
      <summary className="flex cursor-pointer list-none items-center gap-1.5">
        {busy && <LoaderIcon className="size-3 animate-spin" />}
        {label}
      </summary>
      <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted/50 p-2">
        {JSON.stringify(
          { input: part.input, ...(part.state === "output-available" ? { output: part.output } : {}) },
          null,
          2,
        )}
      </pre>
    </details>
  )
}

function Message({
  message,
  labels,
  onAnswer,
}: {
  message: UIMessage
  labels: AssistantLabels
  onAnswer: (id: string, approved: boolean) => void
}) {
  if (message.role === "user") {
    const text = message.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n")
    return (
      <div className="ms-10 self-end rounded-2xl bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground">
        {text}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 text-sm">
      {message.parts.map((part, i) => {
        if (part.type === "text") {
          return (
            <Streamdown key={i} className="prose-sm max-w-none [&_table]:text-xs">
              {part.text}
            </Streamdown>
          )
        }
        if (part.type === "dynamic-tool") {
          return <ToolCall key={part.toolCallId} part={part} labels={labels} onAnswer={onAnswer} />
        }
        return null
      })}
    </div>
  )
}

export function AssistantPanel({
  api = "/assistant",
  threadKey = "assistant.thread",
  page = () => window.location.pathname,
  suggestions = [],
  labels: overrides,
  className,
}: AssistantPanelProps) {
  const t = { ...defaultAssistantLabels, ...overrides }
  const [threadId, setThreadId] = useState(() => storedThreadId(threadKey))
  const [input, setInput] = useState("")
  // The thread whose history is on screen. Sending waits for it: a history
  // that arrived after the first send would replace that message.
  const [loaded, setLoaded] = useState<string | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const pageRef = useRef(page)
  pageRef.current = page

  const { messages, setMessages, sendMessage, addToolApprovalResponse, status, stop, error } = useChat({
    id: threadId,
    transport: new DefaultChatTransport({
      api: `${api}/chat`,
      prepareSendMessagesRequest: ({ id, messages }) => ({
        body: { threadId: id, message: messages.at(-1), page: { path: pageRef.current() } },
      }),
    }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  })

  useEffect(() => {
    if (loaded === threadId) return
    let cancelled = false
    fetch(`${api}/threads/${threadId}`)
      .then(async (res): Promise<{ messages: UIMessage[] }> => (res.ok ? res.json() : { messages: [] }))
      .then((data) => {
        if (cancelled) return
        setMessages(data.messages)
        setLoaded(threadId)
      })
      .catch(() => {
        if (!cancelled) setLoaded(threadId)
      })
    return () => {
      cancelled = true
    }
  }, [api, threadId, loaded, setMessages])

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" })
  }, [messages])

  const busy = status === "submitted" || status === "streaming"
  const ready = loaded === threadId

  function send(text: string) {
    const trimmed = text.trim()
    if (!trimmed || busy || !ready) return
    sendMessage({ text: trimmed })
    setInput("")
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    send(input)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    send(input)
  }

  function newChat() {
    const id = newThreadId()
    localStorage.setItem(threadKey, id)
    setMessages([])
    // A thread made here has no history to fetch.
    setLoaded(id)
    setThreadId(id)
  }

  const onAnswer = (id: string, approved: boolean) => addToolApprovalResponse({ id, approved })

  return (
    <div className={cn("flex h-full flex-col", className)}>
      <header className="flex h-12 items-center gap-2 border-b px-4 pe-12">
        <h2 className="text-sm font-medium">{t.title}</h2>
        <Button variant="ghost" size="icon-sm" className="ms-auto" onClick={newChat} title={t.newChat}>
          <PlusIcon className="size-4" />
          <span className="sr-only">{t.newChat}</span>
        </Button>
      </header>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="flex flex-col gap-3 text-sm text-muted-foreground">
            <p>{t.empty}</p>
            <div className="flex flex-col items-start gap-2">
              {suggestions.map((s) => (
                <Button
                  key={s}
                  variant="outline"
                  size="sm"
                  className="h-auto py-1.5 text-start whitespace-normal"
                  onClick={() => send(s)}
                >
                  {s}
                </Button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <Message key={m.id} message={m} labels={t} onAnswer={onAnswer} />
        ))}
        {status === "submitted" && <LoaderIcon className="size-4 animate-spin text-muted-foreground" />}
        {error && <p className="text-sm text-destructive">{t.error}</p>}
        <div ref={bottom} />
      </div>

      <form onSubmit={onSubmit} className="border-t p-3">
        <div className="flex items-end gap-2 rounded-xl border bg-background p-2 focus-within:ring-2 focus-within:ring-ring/40">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t.placeholder}
            rows={1}
            className="field-sizing-content max-h-40 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 text-sm outline-none"
          />
          {busy ? (
            <Button type="button" size="icon-sm" variant="secondary" onClick={() => stop()} title={t.stop}>
              <SquareIcon className="size-3.5" />
              <span className="sr-only">{t.stop}</span>
            </Button>
          ) : (
            <Button type="submit" size="icon-sm" disabled={!input.trim() || !ready} title={t.send}>
              <ArrowUpIcon className="size-4" />
              <span className="sr-only">{t.send}</span>
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}

export default AssistantPanel
