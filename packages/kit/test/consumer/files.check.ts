// Compile-time only: files, imported by name, on an app's own schema and databases.
import { desc, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/postgres"
import { drizzle as d1Drizzle, type AnyD1Database } from "drizzle-orm/d1"
import { pgSchema, text } from "drizzle-orm/pg-core"
import { sqliteTable, text as sqliteText } from "drizzle-orm/sqlite-core"
import { collection } from "@willyim/kit"
import { createFiles, fileRow, fileWhere, type FileBucket } from "@willyim/kit/files"
import { d1FileStore, d1FileTables } from "@willyim/kit/files/d1"
import { pgFileStore, pgFileTables } from "@willyim/kit/files/postgres"

declare const bucket: FileBucket
declare const database: AnyD1Database

const schema = pgSchema("app")
export const { files, fileLinks } = pgFileTables({ schema })
export const receipts = schema.table("receipts", {
  file_id: text("file_id").references(() => files.id),
  total: text("total").notNull(),
})
const notes = sqliteTable("notes", { file_id: sqliteText("file_id"), body: sqliteText("body").notNull() })
const db = drizzle({ connection: "postgres://x" })

const options = { bucket, url: "https://x.test/files", secret: "x".repeat(32) }
const appFiles = createFiles({ ...options, store: pgFileStore(db, { files, fileLinks }) })

export async function postgres() {
  const [row] = await db
    .select()
    .from(files)
    .innerJoin(receipts, eq(receipts.file_id, files.id))
    .orderBy(desc(files.created_at))
  row!.files.size satisfies number
  row!.files.created_at satisfies Date
  row!.receipts.total satisfies string
  // @ts-expect-error every file has a tenant
  await db.insert(files).values({ id: "f" })
}

export async function d1() {
  const tables = d1FileTables()
  const sqlite = d1Drizzle(database)
  const [row] = await sqlite.select().from(tables.files)
  row!.created_at satisfies string
  const [joined] = await sqlite
    .select()
    .from(notes)
    .innerJoin(tables.files, eq(notes.file_id, tables.files.id))
  joined!.notes.body satisfies string
  joined!.files.size satisfies number
  const { file } = await createFiles({ ...options, store: d1FileStore(sqlite, tables) })
    .for({ tenantId: "w1", by: "u1", sees: "all" })
    .read("f")
  file.links[0]!.target satisfies string
}

export const list = collection({
  summary: "List files.",
  permission: "todos:read",
  row: fileRow,
  where: fileWhere,
  fields: { default: ["id", "name"] },
  sorts: { created: { dir: "desc", key: (r) => r.createdAt } },
  defaultSort: "created",
  limit: { default: 50, max: 200 },
  load: (args) => appFiles.for({ tenantId: "w1", by: "u1", sees: "own" }).list(args),
})
