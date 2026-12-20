// A ThreadStore on drizzle + SQLite (D1, better-sqlite3, libsql): the two
// tables an assistant keeps its threads in, and the store over them.
//
// The app declares the tables in its own schema, so drizzle-kit generates the
// migration with the rest of the app's:
//
//   export const { assistantThreads, assistantMessages } = assistantTables()
//
// and opens a store per caller in `assistantHandler`'s `caller`:
//
//   store: drizzleThreadStore(db, { assistantThreads, assistantMessages }, { owner: `user:${sub}` })

import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm"
import type { SQLiteAsyncDatabase } from "drizzle-orm/sqlite-core/async"
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { UIMessage } from "ai"
import type { AssistantThread, ThreadStore } from "../assistant.js"

export type AssistantTablesOptions = {
  /** The threads table's name. Default `assistant_threads`. */
  threads?: string
  /** The messages table's name. Default `assistant_messages`. */
  messages?: string
}

/**
 * The assistant's tables, for the app's drizzle schema:
 *
 * - threads: `id`, `owner` (whose it is, opaque: `user:<sub>`), `scope` (what it
 *   is about, opaque: a project, a tenant; `null` for none), `title`, timestamps.
 * - messages: one AI SDK UI message per row, `parts` as JSON, in `seq` order.
 *   Deleting a thread deletes its messages.
 */
export function assistantTables(options: AssistantTablesOptions = {}) {
  const assistantThreads = sqliteTable(
    options.threads ?? "assistant_threads",
    {
      id: text("id").primaryKey(),
      owner: text("owner").notNull(),
      scope: text("scope"),
      title: text("title"),
      created_at: text("created_at")
        .notNull()
        .default(sql`CURRENT_TIMESTAMP`),
      updated_at: text("updated_at")
        .notNull()
        .default(sql`CURRENT_TIMESTAMP`),
    },
    (t) => [index(`${options.threads ?? "assistant_threads"}_owner_idx`).on(t.owner, t.updated_at)],
  )
  const assistantMessages = sqliteTable(
    options.messages ?? "assistant_messages",
    {
      id: text("id").primaryKey(),
      thread_id: text("thread_id")
        .notNull()
        .references(() => assistantThreads.id, { onDelete: "cascade" }),
      seq: integer("seq").notNull(),
      role: text("role").notNull(),
      parts: text("parts").notNull(),
      created_at: text("created_at")
        .notNull()
        .default(sql`CURRENT_TIMESTAMP`),
    },
    (t) => [index(`${options.messages ?? "assistant_messages"}_thread_idx`).on(t.thread_id, t.seq)],
  )
  return { assistantThreads, assistantMessages }
}

export type AssistantTables = ReturnType<typeof assistantTables>

export type DrizzleThreadStoreOptions = {
  /** Whose threads: every read and write is scoped to this owner. */
  owner: string
  /**
   * What a thread started now is about (the current project, say). Recorded on
   * new threads only; `list` returns every thread of the owner's, whatever its scope.
   */
  scope?: string | null
  /** How many threads `list` returns, newest first. Default 30. */
  limit?: number
  /** A new thread's title from its first message. Default {@link titleOf}. */
  title?: (first: UIMessage) => string | null
}

/** The first words of a message's text, as a thread's title: at most 80 characters, `null` if it has no text. */
export function titleOf(message: UIMessage): string | null {
  const text = message.parts
    .flatMap((p) => (p.type === "text" ? [p.text] : []))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
  if (!text) return null
  return text.length > 80 ? `${text.slice(0, 79)}…` : text
}

// Any SQLite drizzle database: D1 is async, better-sqlite3 sync; both await.
// Relations are `any`: the app's own relations config must not narrow what fits.
type Db = SQLiteAsyncDatabase<"sync" | "async", unknown, any>

/** One caller's {@link ThreadStore} over {@link assistantTables}. */
export function drizzleThreadStore(
  db: Db,
  tables: AssistantTables,
  options: DrizzleThreadStoreOptions,
): ThreadStore {
  const { assistantThreads: threads, assistantMessages: messages } = tables
  const { owner } = options
  const title = options.title ?? titleOf

  async function thread(id: string): Promise<AssistantThread | null> {
    const [row] = await db
      .select({ id: threads.id, title: threads.title })
      .from(threads)
      .where(and(eq(threads.id, id), eq(threads.owner, owner)))
      .limit(1)
    return row ?? null
  }

  return {
    thread,

    async open(id, first) {
      const found = await thread(id)
      if (found) return found
      // Someone else's id stays theirs: no insert, no messages.
      const inserted = await db
        .insert(threads)
        .values({ id, owner, scope: options.scope ?? null, title: title(first) })
        .onConflictDoNothing()
        .returning({ id: threads.id, title: threads.title })
      return inserted[0] ?? null
    },

    async list() {
      return db
        .select({ id: threads.id, title: threads.title })
        .from(threads)
        .where(eq(threads.owner, owner))
        .orderBy(desc(threads.updated_at))
        .limit(options.limit ?? 30)
    },

    async messages(id) {
      const rows = await db
        .select({ id: messages.id, role: messages.role, parts: messages.parts })
        .from(messages)
        .innerJoin(threads, eq(threads.id, messages.thread_id))
        .where(and(eq(messages.thread_id, id), eq(threads.owner, owner)))
        .orderBy(asc(messages.seq))
      return rows.map((r) => ({
        id: r.id,
        role: r.role as UIMessage["role"],
        parts: JSON.parse(r.parts),
      }))
    },

    async save(id, list) {
      if (!list.length || !(await thread(id))) return
      const ids = list.map((m) => m.id)
      const known = new Map(
        (
          await db
            .select({ id: messages.id, thread_id: messages.thread_id })
            .from(messages)
            .where(inArray(messages.id, ids))
        ).map((r) => [r.id, r.thread_id]),
      )
      const [top] = await db
        .select({ seq: max(messages.seq) })
        .from(messages)
        .where(eq(messages.thread_id, id))
      let seq = top?.seq ?? 0
      const fresh: (typeof messages.$inferInsert)[] = []
      for (const m of list) {
        const parts = JSON.stringify(m.parts)
        const at = known.get(m.id)
        // A message id from another thread is never touched.
        if (at !== undefined && at !== id) continue
        if (at === id) {
          await db.update(messages).set({ role: m.role, parts }).where(eq(messages.id, m.id))
          continue
        }
        if (fresh.some((f) => f.id === m.id)) continue
        fresh.push({ id: m.id, thread_id: id, seq: ++seq, role: m.role, parts })
      }
      if (fresh.length) await db.insert(messages).values(fresh)
      // Same format as the column default, so `list` sorts by it.
      await db
        .update(threads)
        .set({ updated_at: sql`CURRENT_TIMESTAMP` })
        .where(eq(threads.id, id))
    },
  }
}
