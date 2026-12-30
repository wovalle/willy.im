import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { eq } from "drizzle-orm"

import * as schema from "../app/db/schema"
import { createAuthService, type AuthService } from "../app/lib/auth.server"
import { emailApp } from "../app/lib/consent.server"
import { safeNext } from "../app/lib/next-url"
import { LOGIN_QUERY_HEADER, signInLinkQuery, withoutCode, withoutSignedQuery } from "../app/lib/oauth-query"
import { appStartUrl, wayBack } from "../app/lib/way-back.server"
import * as continueRoute from "../app/routes/continue"
import { createApplication } from "./helpers/fixtures"
import { createTestHarness, routerContext, type TestHarness } from "./helpers/harness"

const ORIGIN = "http://localhost:5173"

describe("into the app without its request", () => {
  let h: TestHarness
  beforeEach(() => {
    h = createTestHarness()
  })
  afterEach(() => h.close())

  const start = async (redirectUris: string[], redirectUri?: string) => {
    const { clientId } = await createApplication(h.ctx, { app: `app${Math.random()}`, redirectUris })
    return appStartUrl(h.ctx, clientId, redirectUri)
  }

  it("is the login next to @willyim/idp's callback, else the app's home page", async () => {
    expect(await start(["https://ink.test/auth/callback"])).toBe("https://ink.test/auth/login")
    expect(await start(["https://ink.test/api/auth/callback"])).toBe("https://ink.test/api/auth/login")
    expect(await start(["https://other.test/oauth2/code"])).toBe("https://other.test/")
  })

  it("is on the host that asked, when the app registered it", async () => {
    const uris = ["http://localhost:3000/auth/callback", "https://a.test/auth/callback", "https://b.test/auth/callback"]
    expect(await start(uris, "https://b.test/auth/callback")).toBe("https://b.test/auth/login")
    expect(await start(uris, "https://evil.test/auth/callback")).toBe("https://a.test/auth/login")
    expect(await start(uris)).toBe("https://a.test/auth/login")
  })

  it("is nowhere for a client anyone could have registered, or an address a browser shouldn't open", async () => {
    await h.ctx.db.insert(schema.oauthClient).values({
      id: "oc_dcr",
      clientId: "dcr",
      name: "Claude",
      redirectUris: ["https://evil.test/auth/callback"],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    expect(await appStartUrl(h.ctx, "dcr")).toBeNull()
    expect(await wayBack(h.ctx, "dcr")).toBeNull()
    expect(await appStartUrl(h.ctx, "nobody")).toBeNull()
    expect(await appStartUrl(h.ctx, null)).toBeNull()
    expect(await start(["myapp://auth/callback"])).toBeNull()
  })

  it("/continue goes there, and home for anyone else; its path is a `next` /login takes", async () => {
    const uri = "https://ink.test/auth/callback"
    const { clientId } = await createApplication(h.ctx, { app: "ink", redirectUris: [uri] })
    const open = async (path: string) =>
      continueRoute
        .loader({ request: new Request(`https://idp.willy.im${path}`), context: routerContext(h.ctx) } as never)
        .catch((res: Response) => res.headers.get("location"))

    const path = (await wayBack(h.ctx, clientId, uri))!
    expect(safeNext(new URLSearchParams({ next: path }))).toBe(path)
    expect(await open(path)).toBe("https://ink.test/auth/login")
    expect(await open("/continue?client_id=nobody&redirect_uri=https://evil.test/")).toBe("/")
  })
})

describe("the sign-in link in the code email", () => {
  let h: TestHarness
  let auth: AuthService
  beforeEach(() => {
    h = createTestHarness()
    auth = createAuthService(h.ctx, ORIGIN)
  })
  afterEach(() => h.close())

  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    auth.handler(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-mode": "cors", ...headers },
        body: JSON.stringify(body),
      }),
    )

  /** Asks for a code on `login` as the page does: the link in the email. */
  async function emailedLink(login: URL): Promise<URL> {
    const res = await post(
      "/auth/email-otp/send-verification-otp",
      {
        email: "ana@example.com",
        type: "sign-in",
        ...(login.searchParams.has("sig") && { oauth_query: login.search.slice(1) }),
      },
      { [LOGIN_QUERY_HEADER]: login.search },
    )
    expect(res.status).toBe(200)
    const line = h.logs.findLast((l) => l.message.startsWith("[auth] sign-in link: "))!
    return new URL(line.message.replace("[auth] sign-in link: ", ""))
  }

  /** The authorize request as the plugin puts it on /login. */
  async function appAsksToSignIn(clientId: string, redirectUri: string) {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "openid profile email",
      state: "app-state",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
    })
    const res = await auth.handler(
      new Request(`${ORIGIN}/auth/oauth2/authorize?${query}`, {
        headers: { accept: "text/html", "sec-fetch-mode": "navigate" },
      }),
    )
    return new URL(res.headers.get("location")!, ORIGIN)
  }

  /** Taps the link: the code is submitted with the request it carries (the client plugin leaves out email and code). */
  const tap = (link: URL) =>
    post("/auth/sign-in/email-otp", {
      email: link.searchParams.get("email"),
      otp: link.searchParams.get("code"),
      oauth_query: withoutCode(link.search).slice(1).replace(/^email=[^&]*&?/, ""),
    })

  it("carries the app's request, so a client with no address of its own resumes it", async () => {
    const uri = "https://ink.test/auth/callback"
    const { clientId } = await createApplication(h.ctx, { app: "ink", allowSignup: true, redirectUris: [uri] })
    const link = await emailedLink(await appAsksToSignIn(clientId, uri))
    expect(link.pathname).toBe("/login/verify")
    expect(link.searchParams.get("client_id")).toBe(clientId)

    const res = await tap(link)
    expect(res.status).toBe(200)
    const { url } = (await res.json()) as { url: string }
    // New here, so the request goes on to ask their name.
    const next = new URL(url, ORIGIN)
    expect(next.pathname).toBe("/name")
    expect(next.searchParams.get("client_id")).toBe(clientId)
  })

  it("asks an invite-only app too: a stranger's tap creates no account", async () => {
    const uri = "https://closed.test/auth/callback"
    const { clientId } = await createApplication(h.ctx, { app: "closed", redirectUris: [uri] })
    const res = await tap(await emailedLink(await appAsksToSignIn(clientId, uri)))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: "signup_not_allowed" })
    expect(await h.ctx.db.select().from(schema.user)).toHaveLength(0)
  })

  it("carries `next`, and is a plain link when there is nothing to carry", async () => {
    const link = await emailedLink(new URL("/login?email=old@example.com&next=%2Flink%2Fdiscord", ORIGIN))
    expect(link.searchParams.get("next")).toBe("/link/discord")
    expect(link.searchParams.getAll("email")).toEqual(["ana@example.com"])
    expect([...(await emailedLink(new URL("/login", ORIGIN))).searchParams.keys()]).toEqual(["email", "code"])
  })

  it("names one of our apps, and never a client that named itself", async () => {
    const send = (pageQuery: string) =>
      post("/auth/email-otp/send-verification-otp", { email: "ana@example.com", type: "sign-in" }, {
        [LOGIN_QUERY_HEADER]: pageQuery,
        "accept-language": "es-DO",
      })
    const { clientId } = await createApplication(h.ctx, { app: "ink", name: "Ink" })
    expect((await send(`?client_id=${clientId}`)).status).toBe(200)
    await h.ctx.db.insert(schema.oauthClient).values({
      id: "oc_dcr",
      clientId: "dcr",
      name: "You won, call 555-0100",
      redirectUris: ["https://evil.test/cb"],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    expect((await send("?client_id=dcr")).status).toBe(200)

    const subjects = h.logs.filter((l) => l.message.startsWith("[auth] OTP for ")).map((l) => l.message)
    expect(subjects[0]).toMatch(/: \d{6} es tu código para entrar a Ink$/)
    expect(subjects[1]).toMatch(/: \d{6} es tu código$/)
  })

  it("comes from the app that Claude wants to enter", async () => {
    const mcp = "https://ink.test/mcp"
    const { clientId } = await createApplication(h.ctx, { app: "ink", name: "Ink", resources: [mcp], color: "#2447c4" })
    const app = { name: "Ink", color: "#2447c4", icon: null }
    expect(await emailApp(h.ctx, `?client_id=claude&resource=${encodeURIComponent(mcp)}`)).toEqual(app)
    expect(await emailApp(h.ctx, `?client_id=claude&resource=${encodeURIComponent("https://evil.test/mcp")}`)).toBeNull()

    // With a logo, its address changes when the logo does.
    const icon = async (logo: string) => {
      await h.ctx.db.update(schema.oauthClient).set({ icon: logo }).where(eq(schema.oauthClient.clientId, clientId))
      return (await emailApp(h.ctx, `?client_id=${clientId}`))!.icon!
    }
    const [one, two] = [await icon("<svg>1</svg>"), await icon("<svg>2</svg>")]
    expect(one).toMatch(new RegExp(`^/icon/${clientId}/logo\\.png\\?v=\\w+$`))
    expect(two).not.toBe(one)
  })

  it("never lets the page's query stand in for the address or the code, or grow without end", () => {
    const query = (pageQuery: string) => signInLinkQuery({ email: "a@b.test", code: "123456", pageQuery })
    expect(query("?email=evil@x.test&code=000000&next=/x")).toBe("email=a%40b.test&code=123456&next=%2Fx")
    expect(query(`?x=${"y".repeat(5000)}`)).toBe("email=a%40b.test&code=123456")
    expect(query('?x="><script>')).not.toMatch(/["<>]/)
  })
})

it("an expired request leaves the way back as `next`", () => {
  const search = "?client_id=a&sig=b&exp=1&email=ana%40x.test&next=%2Faccount"
  expect(withoutSignedQuery(search, "/continue?client_id=a")).toBe(
    "?email=ana%40x.test&next=%2Fcontinue%3Fclient_id%3Da",
  )
  expect(withoutSignedQuery(search, null)).toBe("?email=ana%40x.test&next=%2Faccount")
})
