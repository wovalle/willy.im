// What the Postgres and D1 stores share: every query but the ones each database does its own way.

import { and, eq, exists, inArray, lt, not, or, sql, type SQL, type SQLWrapper } from "drizzle-orm"
import { cursorWhere, orderFor } from "../collection/drizzle.js"
import type { FileLink, FileListArgs, FileScope, FileStore, StoredFile } from "../files.js"

type Column = SQLWrapper
type Tables = {
  files: Record<"id" | "tenant_id" | "uploaded_by" | "name" | "created_at", Column>
  fileLinks: Record<"file_id" | "type" | "target", Column>
}
type FileRecord = {
  id: string
  tenant_id: string
  uploaded_by: string
  name: string
  content_type: string
  size: number
  sha256: string
  key: string
  created_at: unknown
}

export type Dialect = {
  /** `created_at` as the column takes it, from ISO 8601. */
  toTime(iso: string): unknown
  fromTime(value: unknown): string
  /** Whether `column` holds `text`, in any case. */
  contains(column: Column, text: string): SQL
  insert(file: FileRecord, links: { file_id: string; type: string; target: string }[]): Promise<void>
  /** Is this error a foreign key's? */
  isReferenced(error: unknown): boolean
}

/** drizzle hides the driver's error in `cause`: this walks them all. */
export function* causes(error: unknown): Generator<{ code?: unknown; message?: unknown }> {
  for (let e = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) yield e
}

// The query builders of two dialects have no common callable type, so `db` is `any` here and
// each entry types its own.
export function fileStore(db: any, tables: Tables, dialect: Dialect): FileStore {
  const { files, fileLinks } = tables

  const inScope = (scope: FileScope) =>
    and(
      eq(files.tenant_id, scope.tenantId),
      scope.owner === undefined ? undefined : eq(files.uploaded_by, scope.owner),
    )

  const toStored = (r: FileRecord): StoredFile => ({
    id: r.id,
    tenantId: r.tenant_id,
    uploadedBy: r.uploaded_by,
    name: r.name,
    contentType: r.content_type,
    size: r.size,
    sha256: r.sha256,
    key: r.key,
    createdAt: dialect.fromTime(r.created_at),
  })

  const isLink = (link: { type: string; target?: string }) =>
    and(
      eq(fileLinks.type, link.type),
      link.target === undefined ? undefined : eq(fileLinks.target, link.target),
    )

  const hasLink = (condition?: SQL) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(fileLinks)
        .where(and(eq(fileLinks.file_id, files.id), condition)),
    )

  /** The rows with their links, 90 files a query: D1 takes 100 parameters. */
  async function withLinks(rows: FileRecord[]) {
    const byFile = new Map<string, FileLink[]>(rows.map((r) => [r.id, []]))
    const ids = [...byFile.keys()]
    for (let i = 0; i < ids.length; i += 90) {
      const links: ({ file_id: string } & FileLink)[] = await db
        .select({ file_id: fileLinks.file_id, type: fileLinks.type, target: fileLinks.target })
        .from(fileLinks)
        .where(inArray(fileLinks.file_id, ids.slice(i, i + 90)))
        .orderBy(fileLinks.type, fileLinks.target)
      for (const { file_id, ...link } of links) byFile.get(file_id)?.push(link)
    }
    return rows.map((r) => ({ ...toStored(r), links: byFile.get(r.id)! }))
  }

  return {
    insert: (file, links) =>
      dialect.insert(
        {
          id: file.id,
          tenant_id: file.tenantId,
          uploaded_by: file.uploadedBy,
          name: file.name,
          content_type: file.contentType,
          size: file.size,
          sha256: file.sha256,
          key: file.key,
          created_at: dialect.toTime(file.createdAt),
        },
        links.map((l) => ({ file_id: file.id, ...l })),
      ),

    async find(scope, id) {
      const rows = await db
        .select()
        .from(files)
        .where(and(eq(files.id, id), inScope(scope)))
      return (await withLinks(rows))[0] ?? null
    },

    async list(scope, { where = {}, dir = "desc", limit, after = null, select }: FileListArgs) {
      const columns = [files.created_at, files.id]
      const condition = and(
        inScope(scope),
        where.name === undefined ? undefined : dialect.contains(files.name, where.name),
        where.link && hasLink(isLink(where.link)),
        where.linked === undefined ? undefined : where.linked ? hasLink() : not(hasLink()),
        where.before === undefined
          ? undefined
          : lt(files.created_at, dialect.toTime(new Date(where.before).toISOString())),
        cursorWhere(columns, after && { ...after, key: dialect.toTime(String(after.key)) }, dir),
      )
      const rows: FileRecord[] = await db
        .select()
        .from(files)
        .where(condition)
        .orderBy(...orderFor(columns, dir))
        .limit(limit)
      if (!select || select.includes("links")) return withLinks(rows)
      return rows.map((r) => ({ ...toStored(r), links: [] }))
    },

    async link(id, links) {
      try {
        await db
          .insert(fileLinks)
          .values(links.map((l) => ({ file_id: id, ...l })))
          .onConflictDoNothing()
        return "linked"
      } catch (error) {
        if (dialect.isReferenced(error)) return "gone"
        throw error
      }
    },

    async unlink(id, links) {
      await db.delete(fileLinks).where(and(eq(fileLinks.file_id, id), or(...links.map(isLink))))
    },

    async unlinkAll(tenantId, link) {
      const ids = db.select({ id: files.id }).from(files).where(eq(files.tenant_id, tenantId))
      await db.delete(fileLinks).where(and(isLink(link), inArray(fileLinks.file_id, ids)))
    },

    async remove(id) {
      try {
        await db.delete(files).where(eq(files.id, id))
        return "removed"
      } catch (error) {
        if (dialect.isReferenced(error)) return "in_use"
        throw error
      }
    },
  }
}
