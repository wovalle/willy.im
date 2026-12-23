// Two apps that sign in with Guachi the way real ones do, through @willyim/idp.
// Their OAuth clients are in seed.sql.
import { createServer } from "node:http"

import { createIdp, memorySessions } from "@willyim/idp"
import { createAuthRoute } from "@willyim/idp/react-router"

const escape = (text) => text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)

function serve({ clientId, port }) {
  const origin = `http://127.0.0.1:${port}`
  const idp = createIdp({
    issuer: "http://localhost:5173/auth",
    clientId,
    clientSecret: "e2e-app-secret",
    sessions: memorySessions(),
    session: { secret: "e2e-only-not-a-secret-e2e-only-not-a-secret", secure: false },
  })
  const auth = createAuthRoute(() => idp)

  async function respond(request) {
    if (new URL(request.url).pathname.startsWith("/auth/")) return auth.loader({ request })
    const session = await idp.getSession(request)
    const text = session ? `Signed in: ${session.name}, ${session.email}` : "Signed out"
    return new Response(`<!doctype html><title>${clientId}</title><h1>${escape(text)}</h1>`, {
      headers: { "content-type": "text/html; charset=utf-8" },
    })
  }

  createServer(async (req, res) => {
    const headers = { cookie: req.headers.cookie ?? "" }
    const response = await respond(new Request(origin + req.url, { headers })).catch(
      (error) => new Response(String(error?.stack ?? error), { status: 500 }),
    )
    for (const [name, value] of response.headers) res.appendHeader(name, value)
    res.writeHead(response.status).end(await response.text())
  }).listen(port, "127.0.0.1")
}

serve({ clientId: "colmado", port: 4100 })
serve({ clientId: "finca", port: 4101 })
