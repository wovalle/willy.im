import { PGlite } from "@electric-sql/pglite"
import { createHash } from "node:crypto"
import { getTableConfig as pgConfig, pgSchema, pgTable, text as pgText } from "drizzle-orm/pg-core"
import { getTableConfig as sqliteConfig } from "drizzle-orm/sqlite-core"
import { drizzle as d1Drizzle } from "drizzle-orm/d1"
import { drizzle as pgDrizzle } from "drizzle-orm/pglite"
import { Miniflare } from "miniflare"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"
import { d1FileStore, d1FileTables } from "../src/files/d1.js"
import { pgFileStore, pgFileTables } from "../src/files/postgres.js"
import { createFiles, fileRow, fileWhere, type FileBucket, type FileStore } from "../src/files.js"
import { collection, createApp, declareService } from "../src/index.js"
import { auth, context } from "./fixture.js"

const secret = "a secret of thirty-two characters"
const url = "https://app.example/files"
const bytes = (text: string) => new TextEncoder().encode(text)
const text = (b: Uint8Array) => new TextDecoder().decode(b)
const invoice = (target: string) => ({ type: "invoice", target })
const status = (n: number) =>
  expect.toSatisfy((e: unknown) => e instanceof Response && e.status === n, `a ${n}`)

function memoryBucket() {
  const objects = new Map<string, Uint8Array>()
  const bucket: FileBucket = {
    put: async (key, value) => void objects.set(key, value.slice()),
    get: async (key) => {
      const o = objects.get(key)
      return o ? { arrayBuffer: async () => o.slice().buffer } : null
    },
    delete: async (key) => void objects.delete(key),
  }
  return { bucket, objects }
}

const put = (link: string, body: BodyInit, init: RequestInit = {}) =>
  new Request(link, { method: "PUT", body, ...init })

type Harness = { store: FileStore; exec: (sql: string) => Promise<unknown> }

let mf: Miniflare
beforeAll(() => {
  mf = new Miniflare({
    modules: true,
    script: `export default { fetch() { return new Response("ok") } }`,
    d1Databases: { DB: "files-test" },
  })
})
afterAll(() => mf.dispose())

async function onPostgres(): Promise<Harness> {
  const client = new PGlite()
  await client.exec(`
    CREATE SCHEMA app;
    CREATE TABLE app.files (id text PRIMARY KEY, tenant_id text NOT NULL, uploaded_by text NOT NULL, name text NOT NULL,
      content_type text NOT NULL, size integer NOT NULL, sha256 text NOT NULL, key text NOT NULL,
      created_at timestamp (3) with time zone NOT NULL);
    CREATE TABLE app.file_links (file_id text NOT NULL REFERENCES app.files (id) ON DELETE CASCADE,
      type text NOT NULL, target text NOT NULL, PRIMARY KEY (file_id, type, target));
    CREATE TABLE app.receipts (id text PRIMARY KEY, file_id text NOT NULL REFERENCES app.files (id));`)
  const tables = pgFileTables({ schema: pgSchema("app") })
  return {
    store: pgFileStore(pgDrizzle({ client }), tables),
    exec: (sql) => client.exec(sql.replace("receipts", "app.receipts")),
  }
}

async function onD1(): Promise<Harness> {
  const d1 = await mf.getD1Database("DB")
  for (const sql of [
    "DROP TABLE IF EXISTS receipts",
    "DROP TABLE IF EXISTS file_links",
    "DROP TABLE IF EXISTS files",
    `CREATE TABLE files (id text PRIMARY KEY NOT NULL, tenant_id text NOT NULL, uploaded_by text NOT NULL, name text NOT NULL,
      content_type text NOT NULL, size integer NOT NULL, sha256 text NOT NULL, key text NOT NULL, created_at text NOT NULL)`,
    `CREATE TABLE file_links (file_id text NOT NULL REFERENCES files (id) ON DELETE CASCADE,
      type text NOT NULL, target text NOT NULL, PRIMARY KEY (file_id, type, target))`,
    "CREATE TABLE receipts (id text PRIMARY KEY, file_id text NOT NULL REFERENCES files (id))",
  ])
    await d1.prepare(sql).run()
  return {
    store: d1FileStore(d1Drizzle(d1 as never), d1FileTables()),
    exec: (sql) => d1.prepare(sql).run(),
  }
}

describe.each([
  ["Postgres", onPostgres],
  ["D1", onD1],
])("files on %s", (_, open) => {
  let harness: Harness
  let store: FileStore
  let bucket: FileBucket
  let objects: Map<string, Uint8Array>
  let files: ReturnType<typeof createFiles>

  beforeEach(async () => {
    harness = await open()
    store = harness.store
    ;({ bucket, objects } = memoryBucket())
    files = createFiles({ bucket, store, url, secret, maxBytes: 100 })
  })
  afterEach(() => vi.useRealTimers())

  const ana = () => files.for({ tenantId: "initech", by: "ana", sees: "own" })
  const boss = () => files.for({ tenantId: "initech", by: "boss", sees: "all" })
  const stored = async (name = "a.txt", links = [] as { type: string; target: string }[]) =>
    ana().add({ name, bytes: bytes(name), links })

  test("an upload link stores the bytes, details and links it was made for", async () => {
    const link = await ana().uploadLink({
      name: "march.csv",
      contentType: "text/csv",
      links: [invoice("1"), { type: "person", target: "p" }],
    })
    expect(objects.size).toBe(0)
    const res = (await files.handle(put(link.url, bytes("a,b"))))!
    expect(res.status).toBe(201)
    const file = await res.json()
    expect(file).toEqual({
      id: link.id,
      name: "march.csv",
      contentType: "text/csv",
      size: 3,
      sha256: createHash("sha256").update("a,b").digest("hex"),
      uploadedBy: "ana",
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      links: [invoice("1"), { type: "person", target: "p" }],
    })
    expect(fileRow.parse(file)).toEqual(await ana().get(link.id))
    const read = await ana().read(link.id)
    expect(text(read.bytes)).toBe("a,b")
  })

  test("an upload link works once; the first file stays as it was", async () => {
    const link = await ana().uploadLink({ name: "a.txt" })
    expect((await files.handle(put(link.url, "first")))!.status).toBe(201)
    const again = (await files.handle(put(link.url, "second")))!
    expect(again.status).toBe(409)
    expect(await again.json()).toEqual({ error: expect.stringContaining(link.id) })
    expect(text((await ana().read(link.id)).bytes)).toBe("first")
    expect(objects.size).toBe(1)
  })

  test("an upload link stays used after its file is deleted", async () => {
    const link = await ana().uploadLink({ name: "a.txt" })
    await files.handle(put(link.url, "first"))
    await ana().delete(link.id)
    expect((await files.handle(put(link.url, "second")))!.status).toBe(409)
    await expect(ana().get(link.id)).rejects.toEqual(status(404))
    expect([...objects.values()].filter((o) => o.length)).toEqual([])
  })

  test("two uploads on one link at once: one is stored, whole", async () => {
    const link = await ana().uploadLink({ name: "a.txt", links: [invoice("1")] })
    const all = await Promise.all(["one", "two", "six"].map((b) => files.handle(put(link.url, b))))
    expect(all.map((r) => r!.status).sort()).toEqual([201, 409, 409])
    expect(objects.size).toBe(1)
    expect((await ana().read(link.id)).file.size).toBe(3)
  })

  test("an expired, changed or made-up link stores nothing", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const link = await ana().uploadLink({ name: "a.txt" })
    const other = createFiles({ bucket, store, url, secret: secret.replace("a", "b") })
    const forged = await other.for({ tenantId: "initech", by: "ana", sees: "all" }).uploadLink({ name: "a.txt" })
    const [payload, signature] = link.url.slice(url.length + 1).split(".")
    const claims = JSON.parse(atob(payload!))
    const changed = btoa(JSON.stringify({ ...claims, tenantId: "globex" })).replace(/=+$/, "")
    // Same secret, other address: another mount's links, with its own limits.
    const mount = createFiles({ bucket, store, url: `${url}/big`, secret })
    const elsewhere = await mount.for({ tenantId: "initech", by: "ana", sees: "own" }).uploadLink({ name: "a" })
    const moved = elsewhere.url.replace("/files/big/", "/files/")
    for (const bad of [moved, forged.url, `${url}/${changed}.${signature}`, `${url}/x`, `${url}/`, `${url}/a.b.c`])
      expect((await files.handle(put(bad, "x")))!.status).toBe(404)
    vi.setSystemTime(Date.now() + 901_000)
    expect((await files.handle(put(link.url, "x")))!.status).toBe(410)
    expect(objects.size).toBe(0)
  })

  test("a file over the limit or empty is refused, whatever its Content-Length says", async () => {
    const { url: link } = await ana().uploadLink({ name: "a.txt" })
    expect((await files.handle(put(link, "x".repeat(101))))!.status).toBe(413)
    const streamed = new ReadableStream({
      start(c) {
        for (let i = 0; i < 11; i++) c.enqueue(bytes("x".repeat(10)))
        c.close()
      },
    })
    const lying = put(link, streamed, { duplex: "half" } as RequestInit)
    expect((await files.handle(lying))!.status).toBe(413)
    expect((await files.handle(put(link, "")))!.status).toBe(400)
    await expect(ana().add({ name: "a", bytes: bytes("x".repeat(101)) })).rejects.toEqual(status(422))
    expect(objects.size).toBe(0)
    // A refused upload doesn't spend the link.
    expect((await files.handle(put(link, "x".repeat(100))))!.status).toBe(201)
  })

  test("a link does one thing, and other paths are the app's", async () => {
    const up = await ana().uploadLink({ name: "a.txt" })
    const wrong = (await files.handle(new Request(up.url)))!
    expect([wrong.status, wrong.headers.get("allow")]).toEqual([405, "PUT"])
    const { id } = await stored()
    const down = await ana().downloadLink(id)
    expect((await files.handle(put(down.url, "x")))!.status).toBe(405)
    expect(await files.handle(new Request("https://app.example/filesystem"))).toBeNull()
    expect(await files.handle(new Request("https://app.example/"))).toBeNull()
  })

  test("a download is an attachment that can't run as a page, until it expires or the file is deleted", async () => {
    const file = await ana().add({
      name: 'año "1".html',
      contentType: "text/html",
      bytes: bytes("<script>"),
    })
    const link = await ana().downloadLink(file.id)
    const res = (await files.handle(new Request(link.url)))!
    expect(await res.text()).toBe("<script>")
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "text/html",
      "content-disposition": `attachment; filename="a_o _1_.html"; filename*=UTF-8''a%C3%B1o%20%221%22.html`,
      "content-security-policy": "sandbox; default-src 'none'",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    })
    await ana().delete(file.id)
    expect((await files.handle(new Request(link.url)))!.status).toBe(404)
  })

  test("someone else's file doesn't exist, for every call", async () => {
    const { id } = await stored()
    const strangers = [
      files.for({ tenantId: "initech", by: "bob", sees: "own" }),
      files.for({ tenantId: "globex", by: "ana", sees: "own" }),
      files.for({ tenantId: "globex", by: "boss", sees: "all" }),
    ]
    for (const them of strangers) {
      await expect(them.get(id)).rejects.toEqual(status(404))
      await expect(them.read(id)).rejects.toEqual(status(404))
      await expect(them.downloadLink(id)).rejects.toEqual(status(404))
      await expect(them.link(id, [invoice("1")])).rejects.toEqual(status(404))
      await expect(them.unlink(id, [invoice("1")])).rejects.toEqual(status(404))
      await expect(them.delete(id)).rejects.toEqual(status(404))
      expect((await them.list({ limit: 10 })).rows).toEqual([])
    }
    expect((await boss().get(id)).links).toEqual([])
    expect((await boss().list({ limit: 10 })).rows).toHaveLength(1)
  })

  test("a caller without a tenant or an identity is a bug, not everybody", () => {
    const who = { tenantId: "initech", by: "ana", sees: "all" }
    for (const missing of ["tenantId", "by", "sees"])
      for (const value of ["", undefined])
        expect(() => files.for({ ...who, [missing]: value } as never), missing).toThrow("needs")
    expect(() => createFiles({ bucket, store, url, secret: "short" })).toThrow("32")
  })

  test("links: several per file, added twice is once, removed one by one", async () => {
    const { id } = await stored("a.txt", [invoice("1")])
    await ana().link(id, [invoice("1"), invoice("2"), { type: "person", target: "p" }])
    expect((await ana().get(id)).links).toEqual([
      invoice("1"),
      invoice("2"),
      { type: "person", target: "p" },
    ])
    const left = await ana().unlink(id, [invoice("1"), { type: "person", target: "p" }])
    expect(left.links).toEqual([invoice("2")])
    await expect(ana().link(id, [{ type: "Not Valid", target: "x" }])).rejects.toEqual(status(422))
    await expect(ana().link(id, [invoice("a\u0000")])).rejects.toEqual(status(422))
    expect(await store.link("no such file", [invoice("1")])).toBe("gone")
    const many = Array.from({ length: 21 }, (_, i) => invoice(String(i)))
    await expect(ana().link(id, many)).rejects.toEqual(status(422))
    expect((await ana().link(id, many.slice(1))).links).toHaveLength(20)
  })

  test("list filters by link, by none, by name and by age", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T00:00:00Z") })
    await stored("old_1.txt", [invoice("1")])
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"))
    await stored("NEW-100%.txt", [invoice("2"), { type: "person", target: "1" }])
    await stored("loose.txt")
    const names = async (where: z.infer<typeof fileWhere>) =>
      (await boss().list({ where, limit: 10 })).rows.map((r) => r.name).sort()
    expect(await names({ link: invoice("1") })).toEqual(["old_1.txt"])
    expect(await names({ link: { type: "invoice" } })).toEqual(["NEW-100%.txt", "old_1.txt"])
    expect(await names({ link: { type: "invoice", target: "3" } })).toEqual([])
    expect(await names({ linked: false })).toEqual(["loose.txt"])
    expect(await names({ linked: true })).toEqual(["NEW-100%.txt", "old_1.txt"])
    expect(await names({ before: "2027-01-02T00:00:00Z" })).toEqual(["old_1.txt"])
    expect(await names({ before: "2027-01-02T01:00:00+02:00" })).toEqual(["old_1.txt"])
    expect(await names({ name: "new" })).toEqual(["NEW-100%.txt"])
    expect(await names({ name: "0%" })).toEqual(["NEW-100%.txt"])
    expect(await names({ name: "d_" })).toEqual(["old_1.txt"])
    expect(await names({ name: "x".repeat(200) })).toEqual([])
  })

  test("a file whose thing is gone belongs to nothing once the app forgets it", async () => {
    const mine = await stored("a.txt", [invoice("1")])
    const both = await stored("b.txt", [invoice("1"), invoice("2")])
    const theirs = await files
      .for({ tenantId: "globex", by: "x", sees: "all" })
      .add({ name: "c", bytes: bytes("c"), links: [invoice("1")] })
    await files.unlinkAll("initech", invoice("1"))
    const loose = await boss().list({ where: { linked: false }, limit: 10 })
    expect(loose.rows.map((r) => r.id)).toEqual([mine.id])
    expect((await boss().get(both.id)).links).toEqual([invoice("2")])
    const globex = files.for({ tenantId: "globex", by: "x", sees: "all" })
    expect((await globex.get(theirs.id)).links).toEqual([invoice("1")])
  })

  test("delete takes the row, the links and the bytes", async () => {
    const { id } = await stored("a.txt", [invoice("1")])
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 901_000 })
    await ana().delete(id)
    await expect(ana().get(id)).rejects.toEqual(status(404))
    expect(objects.size).toBe(0)
    expect((await boss().list({ where: { link: invoice("1") }, limit: 10 })).rows).toEqual([])
  })

  test("a file another table references can't be deleted, and keeps its bytes", async () => {
    const { id } = await stored()
    await harness.exec(`INSERT INTO receipts (id, file_id) VALUES ('r1', '${id}')`)
    await expect(ana().delete(id)).rejects.toEqual(status(409))
    expect(text((await ana().read(id)).bytes)).toBe("a.txt")
  })

  test("a bucket that fails to delete leaves no file behind", async () => {
    const { id } = await stored()
    bucket.delete = async () => {
      throw new Error("down")
    }
    await ana().delete(id)
    await expect(ana().get(id)).rejects.toEqual(status(404))
  })

  test("a failed insert cleans its bytes; one that went through unheard is kept", async () => {
    const { insert } = store
    store.insert = async () => {
      throw new Error("lost")
    }
    await expect(stored()).rejects.toThrow("lost")
    expect(objects.size).toBe(0)
    store.insert = async (...args) => {
      await insert(...args)
      throw new Error("lost")
    }
    const { id } = await stored()
    expect(text((await ana().read(id)).bytes)).toBe("a.txt")
  })

  test("the row and its links are written together or not at all", async () => {
    const bad = { type: "invoice", target: null as unknown as string }
    const row = (id: string) => ({
      id,
      tenantId: "initech",
      key: "k",
      name: "a",
      contentType: "text/plain",
      size: 1,
      sha256: "",
      uploadedBy: "ana",
      createdAt: new Date().toISOString(),
    })
    await expect(store.insert(row("f1"), [bad])).rejects.toThrow()
    expect(await store.find({ tenantId: "initech" }, "f1")).toBeNull()
  })

  test("names and content types are cleaned or refused before a link is made", async () => {
    const name = async (n: string) => (await ana().add({ name: n, bytes: bytes("x") })).name
    expect(await name("../../etc/pass\u0000wd")).toBe("passwd")
    expect(await name("C:\\docs\\año 1.pdf")).toBe("año 1.pdf")
    expect(await name("invoice\u202efdp.exe")).toBe("invoicefdp.exe")
    const long = await name(`${"é".repeat(300)}.xlsx`)
    expect([[...long].length, long.endsWith(".xlsx")]).toEqual([200, true])
    for (const bad of ["", "  ", "docs/", ".."])
      await expect(ana().uploadLink({ name: bad })).rejects.toEqual(status(422))
    for (const contentType of ["nope", "text/html\r\nx: y", "text/html\r\n;charset=utf-8", ""])
      await expect(ana().uploadLink({ name: "a", contentType })).rejects.toEqual(status(422))
    const { contentType } = await stored()
    expect(contentType).toBe("application/octet-stream")
  })

  test("a collection pages through files stored in the same millisecond, none skipped", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T00:00:00.123Z") })
    const ids: string[] = []
    for (let i = 0; i < 5; i++) ids.push((await stored(`${i}`, [invoice("1")])).id)
    const service = declareService(() => ({
      list: collection({
        summary: "List files.",
        permission: "notes:read",
        row: fileRow,
        where: fileWhere,
        fields: { default: ["id", "name"] },
        sorts: { created: { dir: "desc", key: (r) => r.createdAt } },
        defaultSort: "created",
        limit: { default: 2, max: 50 },
        load: (args) => boss().list(args),
      }),
    }))
    const app = createApp({ auth, context, services: { service } } as never) as any
    const ctx = await app.context({ id: "u", grants: ["*"], memberships: [] }, null)
    const seen: string[] = []
    let page = await ctx.services.service.list({ where: { link: invoice("1") } })
    for (;;) {
      expect(page.rows[0]).not.toHaveProperty("links")
      seen.push(...page.rows.map((r: { id: string }) => r.id))
      if (!page.next) break
      page = await ctx.services.service.list(page.next)
    }
    expect(seen).toEqual([...ids].sort().reverse())
    const forged = { key: "nope", id: "x" }
    await expect(boss().list({ limit: 1, after: forged })).rejects.toEqual(status(400))
    const [row] = (await ctx.services.service.list({ select: ["links"] })).rows
    expect(row).toEqual({ links: [invoice("1")] })
  })

  test("a page of 200 files brings their links", async () => {
    const at = new Date().toISOString()
    const insert = (i: number) =>
      store.insert(
        {
          id: `f${i}`,
          tenantId: "initech",
          key: "k",
          name: "a",
          contentType: "text/plain",
          size: 1,
          sha256: "",
          uploadedBy: "ana",
          createdAt: at,
        },
        [invoice(`${i}`)],
      )
    await Promise.all(Array.from({ length: 200 }, (_, i) => insert(i)))
    const { rows } = await boss().list({ limit: 200 })
    expect(rows).toHaveLength(200)
    expect(rows.every((r) => r.links[0]?.target === r.id.slice(1))).toBe(true)
  }, 20_000)
})

test("the tables take other names and the app's own schema", () => {
  const pg = pgFileTables({ schema: pgSchema("app"), files: "docs", links: "doc_links" })
  expect([pgConfig(pg.files).schema, pgConfig(pg.files).name]).toEqual(["app", "docs"])
  expect(pgConfig(pg.fileLinks).name).toBe("doc_links")
  expect(pgConfig(pgFileTables().files).schema).toBeUndefined()
  const d1 = d1FileTables({ files: "docs", links: "doc_links" })
  expect([sqliteConfig(d1.files).name, sqliteConfig(d1.fileLinks).name]).toEqual([
    "docs",
    "doc_links",
  ])
  // An app's table can reference them.
  const receipts = pgTable("receipts", { file_id: pgText("file_id").references(() => pg.files.id) })
  expect(pgConfig(receipts).foreignKeys).toHaveLength(1)
})
