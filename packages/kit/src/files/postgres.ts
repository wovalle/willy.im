// Files on Postgres: the two tables, and the store over them.
//
//   export const { files, fileLinks } = pgFileTables()          // in the app's drizzle schema
//   const store = pgFileStore(db, { files, fileLinks })

import { sql } from "drizzle-orm"
import type { SetIsPrimaryKey, SetNotNull } from "drizzle-orm/pg-core"
import {
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  type PgIntegerBuilder,
  type PgSchema,
  type PgTextBuilder,
  type PgTimestampBuilder,
} from "drizzle-orm/pg-core"
import type { FileStore } from "../files.js"
import { causes, fileStore } from "./store.js"

export type PgFileTablesOptions<F extends string = string, L extends string = string> = {
  /** The Postgres schema the tables go in: the app's own `pgSchema(...)`. Default `public`. */
  schema?: PgSchema
  /** The files table's name. Default `files`. */
  files?: F
  /** The links table's name. Default `file_links`. */
  links?: L
}

/** The columns as drizzle builders, so the app's own drizzle version builds the table types. */
export type PgFileColumns = {
  id: SetIsPrimaryKey<PgTextBuilder>
  tenant_id: SetNotNull<PgTextBuilder>
  uploaded_by: SetNotNull<PgTextBuilder>
  name: SetNotNull<PgTextBuilder>
  content_type: SetNotNull<PgTextBuilder>
  size: SetNotNull<PgIntegerBuilder>
  sha256: SetNotNull<PgTextBuilder>
  key: SetNotNull<PgTextBuilder>
  created_at: SetNotNull<PgTimestampBuilder>
}
export type PgFileLinkColumns = {
  file_id: SetNotNull<PgTextBuilder>
  type: SetNotNull<PgTextBuilder>
  target: SetNotNull<PgTextBuilder>
}

// The names stay literal: a join's rows are keyed by them.
export type PgFileTables<F extends string = string, L extends string = string> = {
  files: ReturnType<typeof pgTable<F, PgFileColumns>>
  fileLinks: ReturnType<typeof pgTable<L, PgFileLinkColumns>>
}

/**
 * The tables, for the app's drizzle schema, so drizzle-kit makes their migration with the rest:
 *
 * - files: one row per stored file. `tenant_id` is whose it is, `key` its object in the bucket.
 * - file links: what each file belongs to, as many as it needs. Deleting a file deletes them.
 *
 * A table of the app that points at a file references `files.id` without a cascade, so a file in
 * use can't be deleted, and links to it as well, so it doesn't show as belonging to nothing.
 */
export function pgFileTables<const F extends string = "files", const L extends string = "file_links">(
  options: PgFileTablesOptions<F, L> = {},
): PgFileTables<F, L> {
  const filesName = options.files ?? "files"
  const linksName = options.links ?? "file_links"
  const table = (options.schema?.table ?? pgTable) as typeof pgTable
  const files = table(
    filesName,
    {
      id: text("id").primaryKey(),
      tenant_id: text("tenant_id").notNull(),
      uploaded_by: text("uploaded_by").notNull(),
      name: text("name").notNull(),
      content_type: text("content_type").notNull(),
      size: integer("size").notNull(),
      sha256: text("sha256").notNull(),
      key: text("key").notNull(),
      // Milliseconds, as a page's cursor carries it: finer times would make pages skip rows.
      created_at: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
    },
    (t) => [index(`${filesName}_tenant_idx`).on(t.tenant_id, t.created_at, t.id)],
  )
  const fileLinks = table(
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
  return { files, fileLinks } as unknown as PgFileTables<F, L>
}

/** A drizzle Postgres database with transactions: postgres.js, node-postgres, PGlite, Neon over WebSocket. */
export type PgFilesDb = {
  select: any
  insert: any
  delete: any
  transaction(run: (tx: any) => Promise<void>): Promise<unknown>
}

export function pgFileStore(db: PgFilesDb, tables: PgFileTables): FileStore {
  return fileStore(db, tables, {
    toTime: (iso) => new Date(iso),
    fromTime: (value) => new Date(value as Date).toISOString(),
    contains: (column, text) => sql`strpos(lower(${column}), lower(${text})) > 0`,
    insert: async (file, links) => {
      await db.transaction(async (tx) => {
        await tx.insert(tables.files).values(file)
        if (links.length) await tx.insert(tables.fileLinks).values(links)
      })
    },
    // 23503 foreign_key_violation, 23001 restrict_violation
    isReferenced: (error) => [...causes(error)].some((e) => e.code === "23503" || e.code === "23001"),
  })
}
