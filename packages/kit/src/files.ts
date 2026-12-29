// Files: the bytes in a bucket, their details and links in the app's database.
//
// A file is only the file. What it says, whether somebody read it and what came out of it
// belong to the app's own objects, which point at the file (`invoice.file_id`) and link to it.
//
//   const files = createFiles({ bucket: env.FILES, store: pgFileStore(db, tables), url, secret })
//
//   const mine = files.for({ tenantId: "initech", by: user.id, sees: "own" })
//   await mine.uploadLink({ name: "statement.xlsx" })   // curl -T statement.xlsx "$url"
//
//   const res = await files.handle(request)             // in the Worker's fetch
//   if (res) return res
//
// The store comes from `@willyim/kit/files/postgres` or `@willyim/kit/files/d1`.

import { z } from "zod"
import type { After, Dir } from "./collection.js"
import { fail } from "./errors.js"
import { openToken, sealToken } from "./files/token.js"
import { getLogger } from "./log.js"

// eslint-disable-next-line no-control-regex
const PRINTABLE = /^[^\u0000-\u001f\u007f]*$/

/** What a file belongs to, in the app's own words: `{ type: "invoice", target: "inv_42" }`. */
export const fileLink = z.object({
  type: z
    .string()
    .regex(/^[a-z][a-z0-9_.-]{0,39}$/, "lowercase letters, digits, _ . -, 40 at most")
    .describe('What kind of thing, in lowercase: "invoice", "conversation", "person".'),
  target: z
    .string()
    .min(1)
    .max(200)
    .regex(PRINTABLE, "no control characters")
    .describe("That thing's id."),
})
export type FileLink = z.infer<typeof fileLink>

/** A file as callers see it: the `row` of a `collection()` of files. */
export const fileRow = z.object({
  id: z.string(),
  name: z.string(),
  contentType: z.string(),
  size: z.number().int().describe("Bytes."),
  sha256: z.string().describe("Of the bytes, in hex: two files with the same one are the same file."),
  uploadedBy: z.string(),
  createdAt: z.string().describe("ISO 8601, UTC."),
  links: z.array(fileLink).describe("What the file belongs to."),
})
export type FileRow = z.infer<typeof fileRow>

/** The filters `list` understands: the `where` of a `collection()` of files. */
export const fileWhere = z.object({
  name: z.string().trim().min(1).max(200).regex(PRINTABLE).optional().describe("Part of the file's name, in any case."),
  link: fileLink
    .partial({ target: true })
    .optional()
    .describe("Files linked to this. Without `target`, to anything of that type."),
  linked: z.boolean().optional().describe("false: only files that belong to nothing."),
  before: z.iso.datetime({ offset: true }).optional().describe("Stored before this moment."),
})
export type FileWhere = z.infer<typeof fileWhere>

/** The part of R2's `R2Bucket` that files use. */
export type FileBucket = {
  put(
    key: string,
    value: Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>
  delete(key: string): Promise<unknown>
}

/** A file's details as the store keeps them. */
export type StoredFile = Omit<FileRow, "links"> & {
  tenantId: string
  /** The object's key in the bucket. */
  key: string
}

/** Which files a store call may touch: a tenant's, or only `owner`'s in it. */
export type FileScope = { tenantId: string; owner?: string }

/** What `list` takes: a `collection()`'s `load` arguments fit as they are. */
export type FileListArgs = {
  where?: FileWhere
  dir?: Dir
  limit: number
  after?: After<unknown, unknown> | null
  /** Without `"links"` in it, rows come back with no links and no query for them. */
  select?: readonly string[]
}

/** Where details and links live. Scoped calls must treat a file outside the scope as missing. */
export type FileStore = {
  /** Writes the file and its links, all or nothing. Rejects when the id is taken. */
  insert(file: StoredFile, links: FileLink[]): Promise<void>
  find(scope: FileScope, id: string): Promise<(StoredFile & { links: FileLink[] }) | null>
  list(scope: FileScope, args: FileListArgs): Promise<(StoredFile & { links: FileLink[] })[]>
  /** `"gone"` when the file was deleted meanwhile. */
  link(id: string, links: FileLink[]): Promise<"linked" | "gone">
  unlink(id: string, links: FileLink[]): Promise<void>
  /** Removes this link from every file of the tenant. */
  unlinkAll(tenantId: string, link: FileLink): Promise<void>
  /** Deletes the row and its links. `"in_use"` when another table still references the file. */
  remove(id: string): Promise<"removed" | "in_use">
}

export type FilesOptions = {
  bucket: FileBucket
  store: FileStore
  /** Where `handle` is mounted, whole: `https://app.example/files`. Links are made under it. */
  url: string
  /** Signs the links. 32 characters or more; changing it ends the links already out. */
  secret: string
  /** The biggest file taken. Default 10 MB; files are held in memory whole. */
  maxBytes?: number
  /** How long a link works, in seconds. Default 900. */
  linkTtl?: number
}

export type FilesCaller = {
  /** Whose files these are: an organization, or one constant in an app with a single one. */
  tenantId: string
  /** Who is calling: `uploadedBy` on what they store. */
  by: string
  /** `"own"`: only the files they uploaded exist for them. `"all"`: every file of the tenant. */
  sees: "own" | "all"
}

export type NewFile = {
  name: string
  /** Default `application/octet-stream`. */
  contentType?: string
  links?: FileLink[]
}

const log = getLogger("files")

const MAX_LINKS = 20
const OCTETS = "application/octet-stream"
const MEDIA_TYPE = /^[a-z0-9][\w.+-]*\/[a-z0-9][\w.+-]*([ \t]*;[ \t]*charset=[\w-]+)?$/i

type PutClaims = {
  op: "put"
  exp: number
  id: string
  tenantId: string
  by: string
  name: string
  type: string
  links: FileLink[]
}
type GetClaims = { op: "get"; exp: number; key: string; name: string; type: string }

/**
 * A file's name as it can be shown and saved: no folders, control or invisible direction
 * characters (nor halves of one), 200 characters at most.
 */
function cleanName(name: string): string {
  const base = name
    .slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]|\p{Cs}/gu, "")
    .trim()
  const chars = [...base]
  if (!base || base === "." || base === "..") fail(422, "A file needs a name.")
  if (chars.length <= 200) return base
  // Keep the extension: it is what tells a program how to open it.
  const ext = /\.[^.]{1,10}$/.exec(base)?.[0] ?? ""
  return chars.slice(0, 200 - ext.length).join("") + ext
}

function cleanType(type: string | undefined): string {
  if (type === undefined) return OCTETS
  if (type.length > 120 || !MEDIA_TYPE.test(type))
    fail(422, `Not a content type: ${JSON.stringify(type.slice(0, 120))}.`)
  return type
}

function cleanLinks(links: FileLink[] | undefined): FileLink[] {
  const seen = new Map<string, FileLink>()
  for (const l of links ?? []) {
    const parsed = fileLink.safeParse(l)
    if (!parsed.success)
      fail(422, `Not a link: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`)
    seen.set(`${parsed.data.type} ${parsed.data.target}`, parsed.data)
  }
  if (seen.size > MAX_LINKS) fail(422, `At most ${MAX_LINKS} links at a time.`)
  return [...seen.values()]
}

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("")

/** Left where a file was deleted while its upload link could still work. See `delete`. */
const spentKey = (id: string) => `spent/${id}`

/** The object behind a file: its own key each time, so a second upload never overwrites a first. */
const newKey = (id: string) => `files/${id}/${crypto.randomUUID()}`

const toRow = ({ tenantId: _, key: __, ...row }: StoredFile & { links: FileLink[] }): FileRow => row

/** RFC 6266: an ASCII name for old programs, the real one beside it. */
function disposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, "_")
  const utf8 = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`
}

/** The whole body, or null once it goes over `max`: a wrong `Content-Length` can't fill the memory. */
async function readUpTo(request: Request, max: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get("content-length") ?? 0) > max) return null
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}

export function createFiles(options: FilesOptions) {
  const { bucket, store, secret } = options
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024
  const linkTtl = options.linkTtl ?? 900
  const url = options.url.replace(/\/+$/, "")
  const path = `${new URL(url).pathname.replace(/\/+$/, "")}/`
  if (secret.length < 32) throw new Error("kit: createFiles needs a secret of 32 characters or more")

  const tooBig = `The file is over the limit of ${maxBytes} bytes.`
  const expiry = () => Math.floor(Date.now() / 1000) + linkTtl
  const linkTo = async (claims: PutClaims | GetClaims) => ({
    url: `${url}/${await sealToken(secret, url, claims)}`,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
  })

  /** Deletes an object no row points at. A failure leaves garbage, never a broken file: it is logged. */
  async function dropObject(key: string) {
    try {
      await bucket.delete(key)
    } catch (error) {
      log.error("file.object_left", { key, error })
    }
  }

  /** Bytes first, then the row: a file that can be found always has its bytes. */
  async function save(
    file: Pick<PutClaims, "id" | "tenantId" | "by" | "name" | "type" | "links">,
    bytes: Uint8Array,
  ): Promise<{ file: FileRow } | "taken"> {
    const { links } = file
    const stored: StoredFile = {
      id: file.id,
      tenantId: file.tenantId,
      key: newKey(file.id),
      name: file.name,
      contentType: file.type,
      size: bytes.byteLength,
      sha256: hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource)),
      uploadedBy: file.by,
      createdAt: new Date().toISOString(),
    }
    await bucket.put(stored.key, bytes, { httpMetadata: { contentType: stored.contentType } })
    try {
      await store.insert(stored, links)
    } catch (error) {
      // The write may have gone through with only its answer lost, so ask before cleaning up.
      // If even asking fails, the object stays: garbage is better than a file without bytes.
      const found = await store.find({ tenantId: file.tenantId }, file.id).catch(() => undefined)
      if (found === undefined) {
        log.error("file.object_left", { key: stored.key, error })
        throw error
      }
      if (found?.key !== stored.key) {
        await dropObject(stored.key)
        if (found) return "taken"
        throw error
      }
    }
    log.info("file.stored", {
      file: stored.id,
      tenant: stored.tenantId,
      by: stored.uploadedBy,
      size: stored.size,
    })
    return { file: toRow({ ...stored, links }) }
  }

  /** The files one caller may see. Make one per request, after deciding who is asking. */
  function forCaller(caller: FilesCaller) {
    const { tenantId, by, sees } = caller
    // A forgotten value must never read as "everybody's".
    if (!tenantId || !by || (sees !== "own" && sees !== "all"))
      throw new Error("kit: files.for needs a tenantId, who is calling, and what they see")
    const scope: FileScope = sees === "all" ? { tenantId } : { tenantId, owner: by }

    const found = async (id: string) =>
      (await store.find(scope, id)) ?? fail(404, `No file ${JSON.stringify(id.slice(0, 80))}.`)

    return {
      /**
       * A link that takes the bytes of one new file, once: `curl -T file "$url"`. Nothing is
       * stored until they arrive, so an upload nobody finished leaves nothing behind. Who may
       * attach a file to what `links` names is the app's to check before asking for the link.
       */
      async uploadLink(file: NewFile): Promise<{ id: string; url: string; expiresAt: string }> {
        const id = crypto.randomUUID()
        const claims: PutClaims = {
          op: "put",
          exp: expiry(),
          id,
          tenantId,
          by,
          name: cleanName(file.name),
          type: cleanType(file.contentType),
          links: cleanLinks(file.links),
        }
        return { id, ...(await linkTo(claims)) }
      },

      /** Stores bytes the app already has. */
      async add(file: NewFile & { bytes: Uint8Array }): Promise<FileRow> {
        if (file.bytes.byteLength === 0) fail(422, "The file is empty.")
        if (file.bytes.byteLength > maxBytes) fail(422, tooBig)
        const saved = await save(
          {
            id: crypto.randomUUID(),
            tenantId,
            by,
            name: cleanName(file.name),
            type: cleanType(file.contentType),
            links: cleanLinks(file.links),
          },
          file.bytes,
        )
        if (saved === "taken") throw new Error("kit: a new file's id was taken")
        return saved.file
      },

      /** Details and links. 404 for a file the caller may not see. */
      async get(id: string): Promise<FileRow> {
        return toRow(await found(id))
      },

      /** One page, newest first unless `dir` says otherwise. */
      async list(args: FileListArgs): Promise<{ rows: FileRow[] }> {
        // Postgres would refuse it as a 500: only a cursor somebody edited gets here.
        if (args.after && Number.isNaN(Date.parse(String(args.after.key)))) fail(400, "Not a cursor.")
        return { rows: (await store.list(scope, args)).map(toRow) }
      },

      /** The bytes, for the app itself. */
      async read(id: string): Promise<{ file: FileRow; bytes: Uint8Array }> {
        const file = await found(id)
        const object = await bucket.get(file.key)
        if (!object) fail(404, `The contents of file ${file.id} are gone.`)
        return { file: toRow(file), bytes: new Uint8Array(await object.arrayBuffer()) }
      },

      /** A link that downloads the file until it expires, for anyone who has it. */
      async downloadLink(id: string): Promise<{ url: string; expiresAt: string }> {
        const { key, name, contentType: type } = await found(id)
        return linkTo({ op: "get", exp: expiry(), key, name, type })
      },

      /** Adds links; one it already has is left as is. The app checks access to their targets. */
      async link(id: string, links: FileLink[]): Promise<FileRow> {
        const clean = cleanLinks(links)
        const file = await found(id)
        if (clean.length && (await store.link(file.id, clean)) === "gone") return this.get(id)
        return toRow(await found(id))
      },

      async unlink(id: string, links: FileLink[]): Promise<FileRow> {
        const clean = cleanLinks(links)
        const file = await found(id)
        if (clean.length) await store.unlink(file.id, clean)
        return toRow(await found(id))
      },

      /**
       * Deletes the file, its links and its bytes, for good. 409 while another table of the app
       * references it. The row goes first: a failure after it leaves an unreachable object, not
       * a file that opens to nothing.
       *
       * An upload link is spent by the file it stored, so deleting that file while the link is
       * still good leaves an empty object that says so.
       */
      async delete(id: string): Promise<void> {
        const file = await found(id)
        if (Date.now() - Date.parse(file.createdAt) <= linkTtl * 1000)
          await bucket.put(spentKey(file.id), new Uint8Array())
        if ((await store.remove(file.id)) === "in_use")
          fail(409, `File ${file.id} is still used by something else.`)
        await dropObject(file.key)
        log.info("file.deleted", { file: file.id, tenant: tenantId, by })
      },
    }
  }

  async function receive(claims: PutClaims, request: Request): Promise<Response> {
    const used = answer(409, `This link was already used, for file ${claims.id}.`)
    if (await store.find({ tenantId: claims.tenantId }, claims.id)) return used
    if (await bucket.get(spentKey(claims.id))) return used
    const bytes = await readUpTo(request, maxBytes)
    if (!bytes) return answer(413, tooBig)
    if (bytes.byteLength === 0) return answer(400, "The file is empty.")
    const saved = await save(claims, bytes)
    if (saved === "taken") return used
    return Response.json(saved.file, { status: 201, headers: PRIVATE })
  }

  async function send(claims: GetClaims): Promise<Response> {
    const object = await bucket.get(claims.key)
    if (!object) return answer(404, "This file was deleted.")
    return new Response(await object.arrayBuffer(), {
      headers: {
        ...PRIVATE,
        "content-type": claims.type,
        "content-disposition": disposition(claims.name),
        // Somebody else's upload is never a page of this app.
        "content-security-policy": "sandbox; default-src 'none'",
      },
    })
  }

  return {
    for: forCaller,

    /**
     * Forgets a thing the app deleted: removes this link from every file of the tenant, so what
     * belonged only to it shows up under `linked: false`. For the app's own code, not a caller's.
     */
    unlinkAll: (tenantId: string, link: FileLink) => store.unlinkAll(tenantId, fileLink.parse(link)),

    /**
     * Serves the links: `PUT` stores a file, `GET` downloads one. The link is the permission, so
     * this goes before the app's own sign-in. Null when the path isn't under `url`.
     */
    async handle(request: Request): Promise<Response | null> {
      const { pathname } = new URL(request.url)
      if (!pathname.startsWith(path)) return null
      const claims = await openToken<PutClaims | GetClaims>(secret, url, pathname.slice(path.length))
      if (!claims) return answer(404, "Not a valid file link.")
      const method = claims.op === "put" ? "PUT" : "GET"
      if (request.method !== method)
        return answer(405, `This link takes a ${method}.`, { allow: method })
      if (claims.exp * 1000 <= Date.now()) return answer(410, "This link expired. Ask for a new one.")
      return claims.op === "put" ? receive(claims, request) : send(claims)
    },
  }
}

/** The files of one app: `for(caller)`, `handle(request)`, `unlinkAll`. */
export type Files = ReturnType<typeof createFiles>
/** The files one caller may see. */
export type CallerFiles = ReturnType<Files["for"]>

const PRIVATE = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
}

const answer = (status: number, error: string, headers?: Record<string, string>) =>
  Response.json({ error }, { status, headers: { ...PRIVATE, ...headers } })
