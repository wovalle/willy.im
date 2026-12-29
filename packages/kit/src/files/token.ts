// Signed claims for a link: base64url(JSON) + "." + base64url(HMAC-SHA256). Anyone can read
// them; only the app can make them.

const encoder = new TextEncoder()

function toBase64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[\w-]+$/.test(text)) return null
  try {
    return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

const hmacKey = (secret: string) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ])

// The address is signed too: another mount with the same secret (and other limits) is another
// app as far as its links go. The prefix keeps a signature made here from meaning anything where the app uses the same
// secret for something else, and the other way round.
const signed = (url: string, payload: string) => encoder.encode(`kit-files:v1:${url}:${payload}`)

export async function sealToken(secret: string, url: string, claims: object): Promise<string> {
  const payload = toBase64Url(encoder.encode(JSON.stringify(claims)))
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), signed(url, payload))
  return `${payload}.${toBase64Url(new Uint8Array(signature))}`
}

/** The claims, or null when this app didn't sign them. Expiry is the caller's to check. */
export async function openToken<T>(secret: string, url: string, token: string): Promise<T | null> {
  const [payload, signature, ...rest] = token.split(".")
  if (!payload || !signature || rest.length) return null
  const bytes = fromBase64Url(signature)
  if (!bytes) return null
  const ok = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret),
    bytes as BufferSource,
    signed(url, payload),
  )
  if (!ok) return null
  return JSON.parse(new TextDecoder().decode(fromBase64Url(payload)!)) as T
}
