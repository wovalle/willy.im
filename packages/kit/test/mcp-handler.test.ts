import { createResourceServer } from "@willyim/idp"
import { beforeAll, describe, expect, test, vi } from "vitest"
import { mcpHandler } from "../src/mcp.js"
import { app, ctxFor } from "./fixture.js"

const issuer = "https://idp.example.com/auth"
const resource = "https://notes.example.com/mcp"

let privateKey: CryptoKey
let jwks: { keys: JsonWebKey[] }

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair
  privateKey = pair.privateKey
  jwks = { keys: [{ ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" } as JsonWebKey] }
})

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const segment = (o: object) => b64url(new TextEncoder().encode(JSON.stringify(o)))

async function jwt(claims: Record<string, unknown>) {
  const input = `${segment({ alg: "EdDSA", kid: "k1", typ: "JWT" })}.${segment(claims)}`
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, privateKey, new TextEncoder().encode(input))
  return `${input}.${b64url(new Uint8Array(sig))}`
}

const tokenFor = (permissions: string[], aud = resource) =>
  jwt({
    iss: issuer,
    aud,
    sub: "user-1",
    exp: Math.floor(Date.now() / 1000) + 300,
    "https://willy.im/permissions": permissions,
  })

const oauth = () =>
  createResourceServer({ issuer, resource, fetch: (async () => Response.json(jwks)) as typeof fetch })

/** A handler whose context grants a token's permissions, and `notes:read` to the API key `key_1`. */
function handler(withOAuth = true) {
  const context = vi.fn(async (request: Request, token: { permissions: string[] } | null) => {
    if (token) return ctxFor(token.permissions as never)
    if (request.headers.get("authorization") === "Bearer key_1") return ctxFor(["notes:read"])
    return null
  })
  return { context, mcp: mcpHandler(app, { context, ...(withOAuth && { oauth: oauth() }) }) }
}

const rpc = (body: object, authorization?: string) =>
  new Request(resource, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(authorization && { authorization }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }),
  })
const listTools = (authorization?: string) => rpc({ method: "tools/list", params: {} }, authorization)
const toolNames = async (res: Response | null) =>
  ((await res!.json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name)

describe("mcpHandler", () => {
  test("no credentials is a 401 whose challenge points at the metadata document", async () => {
    const { mcp } = handler()
    const res = await mcp(listTools())
    expect(res!.status).toBe(401)
    expect(res!.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${resource}/.well-known/oauth-protected-resource"`,
    )
  })

  test("serves the protected resource metadata where the challenge points and at the RFC 9728 path", async () => {
    const { mcp } = handler()
    for (const url of [
      `${resource}/.well-known/oauth-protected-resource`,
      "https://notes.example.com/.well-known/oauth-protected-resource/mcp",
    ]) {
      const res = await mcp(new Request(url))
      expect(res!.status).toBe(200)
      expect(await res!.json()).toEqual({
        resource,
        authorization_servers: [issuer],
        bearer_methods_supported: ["header"],
      })
    }
  })

  test("a verified token reaches the context and lists only the tools its permissions allow", async () => {
    const { mcp, context } = handler()
    const res = await mcp(listTools(`Bearer ${await tokenFor(["notes:read"])}`))
    expect(res!.status).toBe(200)
    expect(context.mock.calls[0]![1]).toMatchObject({ sub: "user-1", permissions: ["notes:read"] })
    const names = await toolNames(res)
    expect(names.length).toBeGreaterThan(0)
    expect(names).toContain("notes_list")
    expect(names).not.toContain("notes_create")
  })

  test("a token without permissions lists no tools", async () => {
    const { mcp } = handler()
    const res = await mcp(listTools(`Bearer ${await tokenFor([])}`))
    expect(res!.status).toBe(200)
    expect(await toolNames(res)).toEqual([])
  })

  test("a token for another resource is a 401 and never reaches the context", async () => {
    const { mcp, context } = handler()
    const res = await mcp(listTools(`Bearer ${await tokenFor(["notes:read"], "https://other.example.com/mcp")}`))
    expect(res!.status).toBe(401)
    expect(res!.headers.get("www-authenticate")).toContain('error="invalid_token"')
    expect(context).not.toHaveBeenCalled()
  })

  test("a bearer that isn't a JWT goes to the context as the app's own credential", async () => {
    const { mcp, context } = handler()
    const res = await mcp(listTools("Bearer key_1"))
    expect(res!.status).toBe(200)
    expect(context.mock.calls[0]![1]).toBeNull()
    expect(await toolNames(res)).toContain("notes_get")
    expect((await mcp(listTools("Bearer nope")))!.status).toBe(401)
  })

  test("tools/call runs as the caller", async () => {
    const { mcp } = handler()
    const res = await mcp(rpc({ method: "tools/call", params: { name: "notes_get", arguments: { id: "1" } } }, "Bearer key_1"))
    const body = (await res!.json()) as { result: { content: { text: string }[] } }
    expect(JSON.parse(body.result.content[0]!.text)).toEqual({ id: "1", title: "First" })
  })

  test("without oauth: a plain Bearer challenge, no metadata, other paths untouched", async () => {
    const { mcp } = handler(false)
    const res = await mcp(listTools())
    expect(res!.status).toBe(401)
    expect(res!.headers.get("www-authenticate")).toBe("Bearer")
    expect(await mcp(new Request(`${resource}/.well-known/oauth-protected-resource`))).toBeNull()
    expect(await mcp(new Request("https://notes.example.com/api/notes.list"))).toBeNull()
  })
})
