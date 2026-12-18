/**
 * `@willyim/kit/mcp`: an MCP server over the caller's tools. `toMcpServer`
 * builds the server for any transport; `mcpHandler` serves it over stateless
 * Streamable HTTP on a `Request -> Response` runtime, with the OAuth discovery
 * an MCP client like Claude needs. The app brings the authentication that
 * produces `ctx`.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js"
import type { KitApp } from "./app.js"
import {
  tools,
  type KitResult,
  type KitTool,
  type ToolContext,
} from "./tools.js"
import type { View } from "./types.js"

/** The MIME type of an MCP Apps view. */
export const VIEW_MIME_TYPE = "text/html;profile=mcp-app"

/** A view's `_meta.ui`: its CSP and border preference, when it sets any. */
function viewMeta(view: View) {
  if (view.csp === undefined && view.prefersBorder === undefined) return undefined
  return {
    ui: {
      ...(view.csp && { csp: view.csp }),
      ...(view.prefersBorder !== undefined && { prefersBorder: view.prefersBorder }),
    },
  }
}

export type McpOptions = {
  /** The server's `instructions`: a string, or computed from the tools this caller sees. */
  instructions?: string | ((tools: KitTool[]) => string | undefined)
}

/**
 * A view's `structuredContent`: an object, so an output that isn't always one
 * (an array, a string, an optional or nullable object) goes in `{ result }`.
 * Decided from the schema's definition, never by parsing probe values.
 */
function viewContent(t: KitTool, data: unknown): Record<string, unknown> {
  if (t.outputZod?._zod.def.type === "object") return data as Record<string, unknown>
  return data === undefined ? {} : { result: data }
}

/** A kit tool as an MCP `Tool`, for apps that register tools on their own server. */
export const toMcpTool = (t: KitTool): Tool => {
  const annotations = t.hints && {
    ...(t.hints.readOnly !== undefined && { readOnlyHint: t.hints.readOnly }),
    ...(t.hints.destructive !== undefined && { destructiveHint: t.hints.destructive }),
    ...(t.hints.idempotent !== undefined && { idempotentHint: t.hints.idempotent }),
  }
  return {
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema as Tool["inputSchema"],
    ...(annotations && Object.keys(annotations).length > 0 && { annotations }),
    ...(t.ui && {
      _meta: {
        ui: {
          resourceUri: t.ui.resourceUri,
          ...(t.ui.visibility && { visibility: t.ui.visibility }),
        },
      },
    }),
  }
}

const errorText = (message: string, fields?: Partial<Record<string, string[]>>) =>
  [
    message,
    ...Object.entries(fields ?? {}).map(([field, errors]) => `- ${field}: ${errors?.join("; ")}`),
  ].join("\n")

/**
 * A tool's result as an MCP `CallToolResult`: the output once, as compact JSON
 * in a text block, plus an image block per `kitImage`. Only a tool with a view
 * also carries `structuredContent`, because that is what the view is fed.
 */
export function toCallToolResult(t: KitTool, r: KitResult): CallToolResult {
  if (!r.ok)
    return { isError: true, content: [{ type: "text", text: errorText(r.message, r.fields) }] }
  const images = r.images.map((i) => ({
    type: "image" as const,
    data: i.data,
    mimeType: i.mediaType,
  }))
  if (!t.outputZod) return { content: [{ type: "text", text: "Done." }, ...images] }
  const text = JSON.stringify(r.data) ?? "null"
  return {
    ...(t.ui && { structuredContent: viewContent(t, r.data) }),
    content: [{ type: "text", text }, ...images],
  }
}

/**
 * An MCP server listing and calling the tools `ctx` may use (`tools(app, ctx)`):
 *
 * - `tools/list`: name, title, description, input JSON Schema, hints as
 *   annotations. No `outputSchema`: a model picks a tool by what it does, and
 *   result schemas were most of the list's bytes, paid by every session.
 * - `tools/call`: the output once, as compact JSON in a text block, and one
 *   image block per `kitImage` in the output. A tool with a view also carries
 *   `structuredContent` for that view. A failure is an `isError` result whose
 *   text carries the message and any invalid-input fields.
 * - A tool outside the caller's list, forbidden or nonexistent, is the same
 *   "Unknown tool" protocol error.
 * - MCP Apps: `resources/list` and `resources/read` serve the views the
 *   caller's tools render (`text/html;profile=mcp-app`); any other URI is
 *   "Unknown resource". Without `views`, no resources capability.
 *
 * Build one per request or session: the list is fixed when it's built.
 */
export function toMcpServer(app: KitApp, ctx: ToolContext, options: McpOptions = {}): Server {
  const list = tools(app, ctx)
  const byName = new Map(list.map((t) => [t.name, t]))
  const instructions =
    typeof options.instructions === "function" ? options.instructions(list) : options.instructions
  const views = app.config.views ?? {}
  // Only the views a tool this caller sees renders.
  const visibleViews = new Map(
    list.flatMap((t) => (t.ui ? [[t.ui.resourceUri, t.ui.view] as const] : [])),
  )
  const server = new Server(
    { name: app.config.name ?? "kit", version: "1.0.0" },
    {
      capabilities: { tools: {}, ...(Object.keys(views).length > 0 && { resources: {} }) },
      ...(instructions && { instructions }),
    },
  )
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: list.map(toMcpTool) }))
  if (Object.keys(views).length > 0) {
    server.setRequestHandler(ListResourcesRequestSchema, () => ({
      resources: [...visibleViews].map(([uri, name]) => {
        const meta = viewMeta(views[name])
        return { uri, name, mimeType: VIEW_MIME_TYPE, ...(meta && { _meta: meta }) }
      }),
    }))
    server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const { uri } = request.params
      const name = visibleViews.get(uri)
      // MCP's "resource not found"
      if (name === undefined) throw new McpError(-32002, `Unknown resource: ${uri}`)
      const view = views[name]
      const text = typeof view.html === "string" ? view.html : await view.html()
      const meta = viewMeta(view)
      return { contents: [{ uri, mimeType: VIEW_MIME_TYPE, text, ...(meta && { _meta: meta }) }] }
    })
  }
  server.setRequestHandler(CallToolRequestSchema, (request) => {
    const t = byName.get(request.params.name)
    if (!t) throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${request.params.name}`)
    return t.call(request.params.arguments ?? {}).then((r) => toCallToolResult(t, r))
  })
  return server
}

/** A verified OAuth access token: the fields of `@willyim/idp`'s `VerifiedAccessToken`. */
export type McpAccessToken = {
  sub: string
  app: string | null
  permissions: string[]
  scopes: string[]
  claims: Record<string, unknown>
}

/** What `mcpHandler` needs of `createResourceServer()` from `@willyim/kit/idp`. */
export type McpResourceServer = {
  verify(
    token: string,
  ): Promise<{ ok: true; token: McpAccessToken } | { ok: false; error: string; description: string }>
  challenge(error?: { error: string; description: string }): string
  metadata(): Record<string, unknown>
}

export type McpHandlerOptions = McpOptions & {
  /** The endpoint's path. Default `/mcp`. */
  path?: string
  /**
   * The OAuth resource server for this endpoint (`createResourceServer` from
   * `@willyim/kit/idp`), whose `resource` is this endpoint's public URL. With
   * it, a bearer JWT is verified here and its metadata document is served;
   * without it, every request goes to `context` as it is.
   */
  oauth?: McpResourceServer
  /**
   * The caller's context, or `null` for a 401. `token` is the verified access
   * token when the bearer was a JWT and `oauth` is set; otherwise `null`, and
   * the request is authenticated the way the app authenticates `/api` (an API
   * key, a session). May throw a `Response`, which is returned as is.
   */
  context: (request: Request, token: McpAccessToken | null) => Promise<ToolContext | null>
}

/** A compact JWS: three non-empty segments. Anything else is the app's credential (an API key). */
const isJwt = (token: string) => {
  const parts = token.split(".")
  return parts.length === 3 && parts.every((p) => p.length > 0)
}

const bearerOf = (request: Request) =>
  /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? null

/**
 * A fetch-style handler serving the app's tools over MCP (stateless Streamable
 * HTTP, JSON responses), or `null` for a request it doesn't own:
 *
 * ```ts
 * const mcp = mcpHandler(app, {
 *   oauth: createResourceServer({ issuer: "https://idp.willy.im/auth", resource: "https://example.com/mcp" }),
 *   context: async (request, token) => {
 *     if (token) return app.context({ kind: "user", id: token.sub, grants: token.permissions }, null)
 *     const principal = await principalFromKey(request)
 *     if (!principal) return null
 *     return app.context(principal, null)
 *   },
 * })
 * // in fetch: const res = await mcp(request); if (res) return res
 * ```
 *
 * - With `oauth`, it serves the Protected Resource Metadata (RFC 9728) at
 *   `<path>/.well-known/oauth-protected-resource`, where the 401 challenge
 *   points, and at `/.well-known/oauth-protected-resource<path>`, where RFC
 *   9728 puts it. A bearer JWT is verified against the IdP; a bad one is a 401,
 *   never retried as an API key.
 * - A `null` context is a 401 with `WWW-Authenticate` (the OAuth challenge
 *   with `oauth`), before any tool is listed.
 * - One server per request, so the tool list is the caller's at that moment.
 */
export function mcpHandler(
  app: KitApp,
  options: McpHandlerOptions,
): (request: Request) => Promise<Response | null> {
  const path = options.path ?? "/mcp"
  const { oauth } = options
  const metadataPaths = new Set([
    `${path}/.well-known/oauth-protected-resource`,
    `/.well-known/oauth-protected-resource${path}`,
  ])
  const unauthorized = (description: string, error?: { error: string; description: string }) =>
    Response.json(
      { error: error?.error ?? "unauthorized", error_description: description },
      { status: 401, headers: { "www-authenticate": oauth ? oauth.challenge(error) : "Bearer" } },
    )

  return async (request) => {
    const { pathname } = new URL(request.url)
    if (oauth && metadataPaths.has(pathname)) {
      if (request.method !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } })
      return Response.json(oauth.metadata())
    }
    if (pathname !== path) return null

    try {
      const bearer = bearerOf(request)
      let token: McpAccessToken | null = null
      if (oauth && bearer && isJwt(bearer)) {
        const verified = await oauth.verify(bearer)
        if (!verified.ok) {
          const error = { error: verified.error, description: verified.description }
          return unauthorized(verified.description, error)
        }
        token = verified.token
      }
      const ctx = await options.context(request, token)
      if (!ctx) return unauthorized("Send `Authorization: Bearer <token>`.")

      const server = toMcpServer(app, ctx, options)
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      })
      await server.connect(transport)
      return await transport.handleRequest(request)
    } catch (e) {
      if (e instanceof Response) return e
      throw e
    }
  }
}
