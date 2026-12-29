// Files on D1: the two tables, and the store over them.
//
//   export const { files, fileLinks } = d1FileTables()          // in the app's drizzle schema
//   const store = d1FileStore(drizzle(env.DB), { files, fileLinks })

import { sql, type IsPrimaryKey, type NotNull } from "drizzle-orm"
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  type SQLiteIntegerBuilder,
  type SQLiteTextBuilder,
} from "drizzle-orm/sqlite-core"
import type { FileStore } from "../files.js"
import { causes, fileStore } from "./store.js"

export type D1FileTablesOptions<F extends string = string, L extends string = string> = {
  /** The files table's name. Default `files`. */
  files?: F
  /** The links table's name. Default `file_links`. */
  links?: L
}

type Text = SQLiteTextBuilder<[string, ...string[]]>

/** The columns as drizzle builders, so the app's own drizzle version builds the table types. */
export type D1FileColumns = {
  id: IsPrimaryKey<NotNull<Text>>
  tenant_id: NotNull<Text>
  uploaded_by: NotNull<Text>
  name: NotNull<Text>
  content_type: NotNull<Text>
  size: NotNull<SQLiteIntegerBuilder>
  sha256: NotNull<Text>
  key: NotNull<Text>
  created_at: NotNull<Text>
}
export type D1FileLinkColumns = {
  file_id: NotNull<Text>
  type: NotNull<Text>
  target: NotNull<Text>
}

// The names stay literal: a join's rows are keyed by them.
export type D1FileTables<F extends string = string, L extends string = string> = {
  files: ReturnType<typeof sqliteTable<F, D1FileColumns>>
  fileLinks: ReturnType<typeof sqliteTable<L, D1FileLinkColumns>>
}

/**
 * The tables, for the app's drizzle schema, so drizzle-kit makes their migration with the rest:
 *
 * - files: one row per stored file. `tenant_id` is whose it is, `key` its object in the bucket,
 *   `created_at` ISO 8601 with milliseconds (`2027-01-31T09:30:00.000Z`).
 * - file links: what each file belongs to, as many as it needs. Deleting a file deletes them.
 *
 * A table of the app that points at a file references `files.id` without a cascade, so a file in
 * use can't be deleted, and links to it as well, so it doesn't show as belonging to nothing.
 */
export function d1FileTables<const F extends string = "files", const L extends string = "file_links">(
  options: D1FileTablesOptions<F, L> = {},
): D1FileTables<F, L> {
  const filesName = options.files ?? "files"
  const linksName = options.links ?? "file_links"
  const files = sqliteTable(
    filesName,
    {
      id: text("id").primaryKey().notNull(),
      tenant_id: text("tenant_id").notNull(),
      uploaded_by: text("uploaded_by").notNull(),
      name: text("name").notNull(),
      content_type: text("content_type").notNull(),
      size: integer("size").notNull(),
      sha256: text("sha256").notNull(),
      key: text("key").notNull(),
      created_at: text("created_at").notNull(),
    },
    (t) => [index(`${filesName}_tenant_idx`).on(t.tenant_id, t.created_at, t.id)],
  )
  const fileLinks = sqliteTable(
    linksName,
    {
      file_id: text("file_id")
        .notNull()
        .references(() => files.id, { onDelete: "cascade" }),
      type: text("type").notNull(),
      target: text("target").notNull(),
    },
    (t) => [
      primaryKey({ columns: [t.file_id, t.type, t.target] }),
      index(`${linksName}_target_idx`).on(t.type, t.target),
    ],
  )
  return { files, fileLinks } as unknown as D1FileTables<F, L>
}

/** `drizzle(env.DB)` from `drizzle-orm/d1`, or another SQLite database with `batch`. */
export type D1FilesDb = { select: any; insert: any; delete: any; batch: any }

export function d1FileStore(db: D1FilesDb, tables: D1FileTables): FileStore {
  return fileStore(db, tables, {
    toTime: (iso) => iso,
    fromTime: String,
    // Not LIKE: D1 takes a pattern of 50 bytes at most.
    contains: (column, text) => sql`instr(lower(${column}), lower(${text})) > 0`,
    // D1 has no transactions to hold open; a batch is all or nothing.
    insert: async (file, links) => {
      const insertFile = db.insert(tables.files).values(file)
      await db.batch(
        links.length ? [insertFile, db.insert(tables.fileLinks).values(links)] : [insertFile],
      )
    },
    isReferenced: (error) =>
      [...causes(error)].some((e) => String(e.message).includes("FOREIGN KEY constraint failed")),
  })
}
