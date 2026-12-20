import Database from "better-sqlite3"
import type { UIMessage } from "ai"
import { getTableConfig } from "drizzle-orm/sqlite-core"
import { drizzle } from "drizzle-orm/better-sqlite3"
import { beforeEach, describe, expect, test } from "vitest"
import { assistantTables, drizzleThreadStore, titleOf } from "../src/assistant/drizzle.js"

const tables = assistantTables()
const DDL = `
  CREATE TABLE assistant_threads (
    id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, scope TEXT, title TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL
  );
  CREATE TABLE assistant_messages (
    id TEXT PRIMARY KEY NOT NULL,
    thread_id TEXT NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL, role TEXT NOT NULL, parts TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL
  );`

const user = (id: string, text: string): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text }],
})
const reply = (id: string, text: string): UIMessage => ({
  id,
  role: "assistant",
  parts: [{ type: "text", text }],
})

let sqlite: Database.Database
let db: ReturnType<typeof drizzle>
const storeOf = (owner: string, scope?: string | null) =>
  drizzleThreadStore(db, tables, { owner, scope })

beforeEach(() => {
  sqlite = new Database(":memory:")
  sqlite.pragma("foreign_keys = ON")
  sqlite.exec(DDL)
  db = drizzle({ client: sqlite })
})

describe("assistantTables", () => {
  test("names the tables assistant_threads and assistant_messages, or what the app asks", () => {
    expect(getTableConfig(tables.assistantThreads).name).toBe("assistant_threads")
    expect(getTableConfig(tables.assistantMessages).name).toBe("assistant_messages")
    const named = assistantTables({ threads: "chat_threads", messages: "chat_messages" })
    expect(getTableConfig(named.assistantThreads).name).toBe("chat_threads")
    expect(getTableConfig(named.assistantMessages).foreignKeys).toHaveLength(1)
  })
})

describe("drizzleThreadStore", () => {
  test("opens a new thread titled by its first message, recording the scope", async () => {
    const store = storeOf("user:ana", "proj_1")
    expect(await store.open("thread-0001", user("m1", "How many  visits\nlast week?"))).toEqual({
      id: "thread-0001",
      title: "How many visits last week?",
    })
    expect(sqlite.prepare("SELECT owner, scope FROM assistant_threads").get()).toEqual({
      owner: "user:ana",
      scope: "proj_1",
    })
  })

  test("opening an existing thread of the owner's returns it unchanged", async () => {
    const store = storeOf("user:ana")
    await store.open("thread-0001", user("m1", "first"))
    expect(await store.open("thread-0001", user("m2", "second"))).toEqual({
      id: "thread-0001",
      title: "first",
    })
  })

  test("another owner's thread id opens as null and its messages stay hidden", async () => {
    const ana = storeOf("user:ana")
    await ana.open("thread-0001", user("m1", "mine"))
    await ana.save("thread-0001", [user("m1", "mine")])
    const bob = storeOf("user:bob")
    expect(await bob.open("thread-0001", user("m9", "hijack"))).toBeNull()
    expect(await bob.thread("thread-0001")).toBeNull()
    expect(await bob.messages("thread-0001")).toEqual([])
    await bob.save("thread-0001", [user("m9", "hijack")])
    expect(await ana.messages("thread-0001")).toEqual([user("m1", "mine")])
  })

  test("saves messages in order and upserts by id", async () => {
    const store = storeOf("user:ana")
    await store.open("thread-0001", user("m1", "q"))
    await store.save("thread-0001", [user("m1", "q")])
    await store.save("thread-0001", [user("m1", "q"), reply("a1", "asking approval")])
    await store.save("thread-0001", [reply("a1", "approved and done"), user("m2", "thanks")])
    expect(await store.messages("thread-0001")).toEqual([
      user("m1", "q"),
      reply("a1", "approved and done"),
      user("m2", "thanks"),
    ])
  })

  test("never touches a message id that belongs to another thread", async () => {
    const store = storeOf("user:ana")
    await store.open("thread-0001", user("m1", "one"))
    await store.open("thread-0002", user("m2", "two"))
    await store.save("thread-0001", [user("m1", "one")])
    await store.save("thread-0002", [user("m1", "overwrite?"), user("m2", "two")])
    expect(await store.messages("thread-0001")).toEqual([user("m1", "one")])
    expect(await store.messages("thread-0002")).toEqual([user("m2", "two")])
  })

  test("lists only the owner's threads, newest first, whatever their scope", async () => {
    const a = storeOf("user:ana", "proj_1")
    await a.open("thread-0001", user("m1", "old"))
    await storeOf("user:ana", "proj_2").open("thread-0002", user("m2", "new"))
    await storeOf("user:bob").open("thread-0003", user("m3", "bob's"))
    sqlite
      .prepare(
        "UPDATE assistant_threads SET updated_at = '2026-01-01 00:00:00' WHERE id = 'thread-0001'",
      )
      .run()
    expect(await a.list()).toEqual([
      { id: "thread-0002", title: "new" },
      { id: "thread-0001", title: "old" },
    ])
  })

  test("deleting a thread deletes its messages", async () => {
    const store = storeOf("user:ana")
    await store.open("thread-0001", user("m1", "q"))
    await store.save("thread-0001", [user("m1", "q")])
    sqlite.prepare("DELETE FROM assistant_threads").run()
    expect(sqlite.prepare("SELECT count(*) AS n FROM assistant_messages").get()).toEqual({ n: 0 })
  })
})

describe("titleOf", () => {
  test("is null for a message with no text and caps long text at 80 characters", () => {
    expect(titleOf({ id: "x", role: "user", parts: [] })).toBeNull()
    const t = titleOf(user("x", "a".repeat(200)))!
    expect(t).toHaveLength(80)
    expect(t.endsWith("…")).toBe(true)
  })
})
