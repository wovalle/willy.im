import { z } from "zod"
import type { KitApp } from "./app.js"
import { available, describeAccess, permitted, toSchema } from "./method.js"
import type { PermissionChecker } from "./permissions.js"
import type { RegistryEntry } from "./registry.js"
import type { SchemaLike } from "./types.js"

export type JsonSchema = {
  type?: string
  format?: string
  enum?: unknown[]
  anyOf?: JsonSchema[]
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
  default?: unknown
  description?: string
  [key: string]: unknown
}

/**
 * What discovery lists for a context: the methods that exist in it (`when`) and
 * that its caller may call. A caller with no credentials (`kind: "anonymous"`)
 * sees every method, as documentation, unless `discovery.anonymous` is "none".
 */
export function visibleTo(
  app: KitApp,
  entries: RegistryEntry[],
  ctx: { caller: PermissionChecker<any> & { kind?: string } },
) {
  const here = entries.filter((e) => available(e.contract, ctx))
  if (ctx.caller.kind === "anonymous") return app.config.discovery?.anonymous === "none" ? [] : here
  return here.filter((e) => permitted(ctx.caller, e.contract.permission))
}

const schemaCache = {
  input: new WeakMap<object, JsonSchema>(),
  output: new WeakMap<object, JsonSchema>(),
}

/**
 * A contract schema as JSON Schema (2020-12, what OpenAPI 3.1 embeds), cached per
 * schema. Dates are ISO strings on the wire: always in outputs, and in inputs
 * only for `z.coerce.date()` (a plain `z.date()` input accepts no JSON value).
 * A `format` makes zod's matching regex redundant, and `type: integer` the
 * safe-integer bounds of `z.int()`.
 */
export function jsonSchema(schema: SchemaLike, io: "input" | "output"): JsonSchema {
  const hit = schemaCache[io].get(schema)
  if (hit) return hit
  const { $schema: _, ...rest } = z.toJSONSchema(toSchema(schema), {
    io,
    unrepresentable: "any",
    override: ({ zodSchema, jsonSchema }) => {
      const def = zodSchema._zod.def as { type: string; coerce?: boolean }
      if (def.type === "date" && (io === "output" || def.coerce))
        Object.assign(jsonSchema, { type: "string", format: "date-time" })
      if (jsonSchema.format) delete jsonSchema.pattern
      // `z.int()` bounds: they say "a safe integer", which `type: integer` already does.
      if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum
      if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum
    },
  }) as JsonSchema
  // Frozen: every caller shares it, so an adapter can't change /openapi.json by mutating it.
  const frozen = deepFreeze(rest)
  schemaCache[io].set(schema, frozen)
  return frozen
}

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const v of Object.values(value)) deepFreeze(v)
  }
  return value
}

/** The wording discovery uses for credentials and errors; `discovery.docs` overrides it. */
const docs = (app: KitApp) => {
  const d = app.config.discovery?.docs
  return {
    key: d?.key ?? "<key>",
    bearer: d?.bearer ?? "An API key, sent as a bearer token.",
    unauthorized: d?.errors?.unauthorized ?? "No credentials, or invalid or expired ones.",
    forbidden: d?.errors?.forbidden ?? "The caller lacks the permission.",
    notFound: d?.errors?.notFound ?? "No such record.",
    conflict: d?.errors?.conflict ?? "The record's state doesn't allow this.",
  }
}

const services = (app: KitApp, methods: RegistryEntry[]) =>
  Object.entries(app.config.services)
    .map(([name, factory]) => ({
      name,
      description: factory.description,
      methods: methods.filter((m) => m.service === name),
    }))
    .filter((s) => s.methods.length > 0)

const ref = (name: string) => ({ $ref: `#/components/responses/${name}` })

/** OpenAPI 3.1: one POST per method, tagged by service, behind a bearer key. */
export function openapi(app: KitApp, methods: RegistryEntry[], origin: string) {
  const text = docs(app)
  const errorSchema = {
    type: "object",
    properties: { error: { type: "string" } },
    required: ["error"],
  }
  const paths = Object.fromEntries(
    methods.map((m) => {
      const { summary, description, input, output, hints } = m.contract
      const permission = describeAccess(m.contract.permission)
      const inputSchema = input && jsonSchema(input, "input")
      const operation = {
        operationId: m.name,
        tags: [m.service],
        summary,
        description: [description, `Requires the \`${permission}\` permission.`]
          .filter(Boolean)
          .join("\n\n"),
        "x-permission": permission,
        // The same hints MCP sends as annotations, for a client that reaches the
        // method over HTTP: what changes nothing, what may delete or overwrite.
        ...(hints && Object.keys(hints).length > 0 && { "x-hints": hints }),
        ...(inputSchema && {
          requestBody: {
            required: (inputSchema.required?.length ?? 0) > 0,
            content: { "application/json": { schema: inputSchema } },
          },
        }),
        responses: {
          ...(output
            ? {
                200: {
                  description: "OK",
                  content: { "application/json": { schema: jsonSchema(output, "output") } },
                },
              }
            : { 204: { description: "Done. No body." } }),
          ...(input && { 400: ref("InvalidInput") }),
          401: ref("Unauthorized"),
          403: ref("Forbidden"),
          404: ref("NotFound"),
          409: ref("Conflict"),
        },
      }
      return [`/api/${m.name}`, { post: operation }]
    }),
  )

  const error = (description: string) => ({
    description,
    content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
  })

  return {
    openapi: "3.1.0",
    info: {
      title: app.config.name ?? "API",
      version: "1",
      description: app.config.description ?? "",
    },
    servers: [{ url: origin }],
    tags: services(app, methods).map((s) => ({
      name: s.name,
      ...(s.description && { description: s.description }),
    })),
    security: [{ bearer: [] }],
    paths,
    components: {
      securitySchemes: {
        bearer: {
          type: "http",
          scheme: "bearer",
          description: text.bearer,
        },
      },
      schemas: {
        Error: errorSchema,
        InvalidInput: {
          type: "object",
          properties: {
            error: { type: "string" },
            fields: {
              type: "object",
              additionalProperties: { type: "array", items: { type: "string" } },
            },
          },
          required: ["error", "fields"],
        },
      },
      responses: {
        InvalidInput: {
          description:
            "The input doesn't match the method's schema. `fields` maps each field to its errors.",
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/InvalidInput" } },
          },
        },
        Unauthorized: error(text.unauthorized),
        Forbidden: error(text.forbidden),
        NotFound: error(text.notFound),
        Conflict: error(text.conflict),
      },
    },
  }
}

/** What `/llms.txt` opens with: the app, and how every call is made. */
function llmsHeader(app: KitApp, origin: string): string[] {
  const lines = [`# ${app.config.name ?? "API"}`, ""]
  if (app.config.description) lines.push(`> ${app.config.description}`, "")
  lines.push(
    `Call a method with \`POST ${origin}/api/<service>.<method>\`, a JSON body (none when it takes no input) and \`Authorization: Bearer ${docs(app).key}\`.`,
    "Errors are JSON `{ error }`; invalid input is a 400 `{ error, fields }`. Dates are ISO 8601 strings.",
    `OpenAPI 3.1: ${origin}/openapi.json`,
    "",
  )
  return lines
}

/** One method in full: summary, description (unless it repeats the summary), permission and input fields. */
function methodLines(m: RegistryEntry): string[] {
  const { summary, description, input } = m.contract
  const permission = describeAccess(m.contract.permission)
  const lines = [`### ${m.name}`, "", summary, ""]
  if (description && description.trim() !== summary.trim()) lines.push(description, "")
  lines.push(`Permission: \`${permission}\`.`)
  const inputFields = input ? fields(jsonSchema(input, "input")) : []
  lines.push(...(inputFields.length ? ["Input:", ...inputFields] : ["No input."]), "")
  return lines
}

/** The same methods as markdown, for a model reading plain text. */
export function llmsTxt(app: KitApp, methods: RegistryEntry[], origin: string): string {
  const lines = llmsHeader(app, origin)
  for (const service of services(app, methods)) {
    lines.push(`## ${service.name}`, "")
    if (service.description) lines.push(service.description, "")
    for (const m of service.methods) lines.push(...methodLines(m))
  }
  return lines.join("\n")
}

/** A list line's text: the first sentence, cut at a word past `max`. */
export function firstSentence(text: string, max = 160): string {
  const one = text.replace(/\s+/g, " ").trim()
  const sentence = one.match(/^.+?[.!?](?=\s+[A-Z(`"]|$)/)?.[0] ?? one
  if (sentence.length <= max) return sentence
  return `${sentence.slice(0, max).replace(/\s+\S*$/, "")}…`
}

/**
 * `/llms.txt?list`: every method the caller may call, one line each (name,
 * read-only mark, first sentence of its summary), no input fields. A model
 * picks from it and then asks `?details=` for the few it needs, instead of
 * reading the whole reference.
 */
export function llmsTxtList(app: KitApp, methods: RegistryEntry[], origin: string): string {
  const lines = [`# ${app.config.name ?? "API"}`, ""]
  if (app.config.description) lines.push(`> ${firstSentence(app.config.description, 300)}`, "")
  lines.push(
    `The ${methods.length} methods you may call, one line each. Pick the ones you need, then read their details by name before calling them: \`GET ${origin}/llms.txt?details=<service>.<method>,<service>\` (a service name brings all its methods). Read-only methods change nothing. Every method in full: \`${origin}/llms.txt\`.`,
    "",
  )
  for (const service of services(app, methods)) {
    lines.push(
      `## ${service.name}${service.description ? `: ${firstSentence(service.description)}` : ""}`,
      "",
    )
    for (const m of service.methods) {
      const readOnly = m.contract.hints?.readOnly ? " (read-only)" : ""
      lines.push(`- \`${m.name}\`${readOnly}: ${firstSentence(m.contract.summary)}`)
    }
    lines.push("")
  }
  return lines.join("\n")
}

/**
 * `/llms.txt?details=a.b,c`: the methods named, and every method of the
 * services named, in full, after the header. A name the caller can't see reads
 * exactly like one that doesn't exist, so nothing leaks.
 */
export function llmsTxtDetails(
  app: KitApp,
  methods: RegistryEntry[],
  origin: string,
  names: string[],
): string {
  const lines = llmsHeader(app, origin)
  const byService = new Map(services(app, methods).map((s) => [s.name, s]))
  const shown = new Set<string>()
  const missing: string[] = []
  for (const name of names) {
    const service = byService.get(name)
    const method = methods.find((m) => m.name === name)
    if (!service && !method) {
      missing.push(name)
      continue
    }
    if (service) {
      lines.push(`## ${service.name}`, "")
      if (service.description) lines.push(service.description, "")
    }
    for (const m of service ? service.methods : [method!]) {
      if (shown.has(m.name)) continue
      shown.add(m.name)
      lines.push(...methodLines(m))
    }
  }
  if (names.length === 0)
    lines.push("No method named: `?details=` takes method or service names, comma-separated.", "")
  if (missing.length > 0)
    lines.push(
      `Not found: ${missing.map((n) => `\`${n}\``).join(", ")}. Only methods you may call are documented; \`${origin}/llms.txt?list\` lists them.`,
      "",
    )
  return lines.join("\n")
}

function fields(schema: JsonSchema, prefix = ""): string[] {
  const required = new Set(schema.required ?? [])
  return Object.entries(schema.properties ?? {}).flatMap(([key, p]) => {
    const name = `${prefix}${key}`
    const notes = [typeOf(p), required.has(key) ? "required" : "optional"]
    if (p.default !== undefined) notes.push(`default ${JSON.stringify(p.default)}`)
    const line = `- \`${name}\`: ${notes.join(", ")}${p.description ? `. ${p.description}` : ""}`
    const nested =
      p.type === "array" && p.items?.properties
        ? fields(p.items, `${name}[].`)
        : p.type === "object" && p.properties
          ? fields(p, `${name}.`)
          : []
    return [line, ...nested]
  })
}

function typeOf(p: JsonSchema): string {
  if (p.enum) return p.enum.map((v) => JSON.stringify(v)).join(" | ")
  if (p.anyOf) return p.anyOf.map(typeOf).join(" | ")
  if (p.type === "array") return `${p.items?.properties ? "object" : typeOf(p.items ?? {})}[]`
  if (p.format) return `${p.type} (${p.format})`
  return p.type ?? "any"
}
