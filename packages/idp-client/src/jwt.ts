/**
 * Verifying a JWT the IdP signed, against its JWKS: the part every token kind
 * shares. Access tokens (`./resource-server.ts`) and back-channel logout tokens
 * (`./backchannel-logout.ts`) each check their own claims on top of it.
 *
 * Signature only: EdDSA (Ed25519), ES256 or RS256 through WebCrypto, so no
 * jose and no deps. The JWKS is cached and refetched once on an unknown `kid`,
 * which is how a key rotation at the IdP is picked up without a restart.
 */

export type JwtVerifierOptions = {
  /** Where the IdP's JWKS lives, or how to find it (from discovery, say). */
  jwksUrl: string | (() => Promise<string>)
  /** How long a fetched JWKS is reused. Default 10 minutes. */
  jwksTtlMs?: number
  fetch?: typeof fetch
  /** Clock seam, for tests. */
  now?: () => number
}

export type JwtHeader = { alg: string; kid?: string; typ?: string }

/** A token whose signature checked out. Its claims are still unchecked. */
export type VerifiedJwt =
  | { ok: true; header: JwtHeader; claims: Record<string, unknown> }
  | { ok: false; description: string }

const DEFAULT_JWKS_TTL_MS = 600_000

type Jwk = {
  kid?: string
  kty: string
  crv?: string
  alg?: string
  x?: string
  y?: string
  n?: string
  e?: string
}

function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4))
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad)
  const out = new Uint8Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
  return out
}

function decodeJson(segment: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(segment)))
}

/** The WebCrypto import + verify params for the algorithms the IdP may sign with. */
function algParams(alg: string): {
  importAlg: EcKeyImportParams | RsaHashedImportParams | Algorithm
  verifyAlg: AlgorithmIdentifier | EcdsaParams | RsaPssParams
} | null {
  switch (alg) {
    case "EdDSA":
      return { importAlg: { name: "Ed25519" }, verifyAlg: { name: "Ed25519" } }
    case "ES256":
      return { importAlg: { name: "ECDSA", namedCurve: "P-256" }, verifyAlg: { name: "ECDSA", hash: "SHA-256" } }
    case "RS256":
      return {
        importAlg: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        verifyAlg: { name: "RSASSA-PKCS1-v1_5" },
      }
    default:
      return null
  }
}

export function createJwtVerifier(options: JwtVerifierOptions) {
  const doFetch = options.fetch ?? fetch
  const now = options.now ?? (() => Date.now())
  const jwksTtlMs = options.jwksTtlMs ?? DEFAULT_JWKS_TTL_MS
  const jwksUrl = typeof options.jwksUrl === "string" ? async () => options.jwksUrl as string : options.jwksUrl

  let jwks: { at: number; keys: Jwk[] } | null = null

  async function loadJwks(force: boolean): Promise<Jwk[]> {
    if (!force && jwks && now() - jwks.at < jwksTtlMs) return jwks.keys
    const res = await doFetch(await jwksUrl())
    if (!res.ok) throw new Error(`jwks fetch failed: ${res.status}`)
    const body = (await res.json()) as { keys?: Jwk[] }
    jwks = { at: now(), keys: body.keys ?? [] }
    return jwks.keys
  }

  /** Find the signing key by kid, refetching ONCE on a miss to catch rotation. */
  async function keyFor(kid: string | undefined): Promise<Jwk | null> {
    const pick = (keys: Jwk[]) => keys.find((k) => (kid ? k.kid === kid : true)) ?? null
    return pick(await loadJwks(false)) ?? pick(await loadJwks(true))
  }

  async function verifySignature(header: JwtHeader, signingInput: string, signature: Uint8Array): Promise<boolean> {
    const params = algParams(header.alg)
    if (!params) return false
    const jwk = await keyFor(header.kid)
    if (!jwk) return false
    const key = await crypto.subtle.importKey("jwk", jwk as JsonWebKey, params.importAlg as never, false, ["verify"])
    return crypto.subtle.verify(
      params.verifyAlg as never,
      key,
      signature as unknown as BufferSource,
      new TextEncoder().encode(signingInput) as unknown as BufferSource,
    )
  }

  /** Decodes `token` and checks its signature. Never throws. */
  async function verify(token: string): Promise<VerifiedJwt> {
    const parts = token.split(".")
    if (parts.length !== 3) return { ok: false, description: "Not a JWT." }
    let header: JwtHeader
    let claims: Record<string, unknown>
    try {
      header = decodeJson(parts[0]!) as JwtHeader
      claims = decodeJson(parts[1]!)
    } catch {
      return { ok: false, description: "Malformed JWT." }
    }
    let valid = false
    try {
      valid = await verifySignature(header, `${parts[0]}.${parts[1]}`, b64urlToBytes(parts[2]!))
    } catch {
      valid = false
    }
    if (!valid) return { ok: false, description: "Bad signature." }
    return { ok: true, header, claims }
  }

  return { verify }
}

export type JwtVerifier = ReturnType<typeof createJwtVerifier>
