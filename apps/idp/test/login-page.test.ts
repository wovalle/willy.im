import { afterEach, describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createRoutesStub } from "react-router"

import { langCookie, langOf } from "../app/lib/lang"
import { loginCopy, signInErrorText } from "../app/lib/login-copy"
import { withoutCallbackError } from "../app/lib/oauth-query"
import * as login from "../app/routes/login"
import * as schema from "../app/db/schema"
import { createApplication, createUser, LOGO } from "./helpers/fixtures"
import { createTestHarness, routerContext, type TestHarness } from "./helpers/harness"

const KEYS = { GOOGLE_CLIENT_ID: "google-client", GOOGLE_CLIENT_SECRET: "google-secret" }

describe("sign-in page", () => {
  let h: TestHarness
  afterEach(() => h.close())

  /** Runs the loader on `path` and renders the page with its data. */
  const render = async (path: string, headers: Record<string, string> = {}) => {
    const loaderData = await login.loader({
      request: new Request(`https://idp.willy.im${path}`, { headers }),
      context: routerContext(h.ctx),
    } as never)
    const Page = () => createElement(login.default, { loaderData } as unknown as Parameters<typeof login.default>[0])
    const Stub = createRoutesStub([{ path: "/login", Component: Page }])
    return renderToStaticMarkup(createElement(Stub, { initialEntries: [path] }))
  }

  it("offers Google only when both keys are set", async () => {
    h = createTestHarness({ env: KEYS })
    expect(await render("/login")).toContain("Continue with Google")
    h.close()
    h = createTestHarness({ env: { GOOGLE_CLIENT_ID: "google-client", GOOGLE_CLIENT_SECRET: "" } })
    const html = await render("/login")
    expect(html).not.toContain("Google")
    expect(html).toContain("Email me a code")
  })

  it("speaks the browser's language, and names the app", async () => {
    h = createTestHarness({ env: KEYS })
    const { clientId } = await createApplication(h.ctx, { app: "ink", name: "Ink", allowSignup: true })
    const html = await render(`/login?client_id=${clientId}&sig=x&exp=9999999999`, {
      "accept-language": "es-DO,es;q=0.9,en;q=0.8",
    })
    expect(html).toContain('lang="es"')
    expect(html).toContain("Antes de entrar a Ink, necesito saber quién eres.")
    expect(html).toContain("Continuar con Google")
    expect(html).toContain("¿Primera vez? Entra con Google o con tu correo.")
  })

  it("asks for the invited email on an invite-only app", async () => {
    h = createTestHarness()
    const { clientId } = await createApplication(h.ctx, { app: "closed", name: "Closed" })
    const html = await render(`/login?client_id=${clientId}&sig=x&exp=9999999999`)
    expect(html).toContain("Closed is invite-only. Which email were you invited with?")
    expect(html).toContain("First time? Use your email.")
  })

  it("shows the app's own logo and color on its door", async () => {
    h = createTestHarness()
    const { clientId } = await createApplication(h.ctx, { app: "ink", name: "Ink", allowSignup: true, color: "#2447c4" })
    await h.ctx.db.update(schema.oauthClient).set({ icon: LOGO })
    const html = await render(`/login?client_id=${clientId}&sig=x&exp=9999999999`)
    expect(html).toContain(`href="data:image/svg+xml,${encodeURIComponent(LOGO)}"`)
    expect(html).toContain('fill="#2447c4"')
  })

  it("calls an app by its other name at that address", async () => {
    h = createTestHarness()
    const redirectUris = ["https://bender.test/callback", "https://ink.test/callback"]
    const sites = [{ host: "ink.test", name: "Ink", logo: null, color: null }]
    const { clientId } = await createApplication(h.ctx, { app: "bender", name: "Bender", redirectUris, sites })
    const at = (uri: string) => render(`/login?${new URLSearchParams({ client_id: clientId, redirect_uri: uri, sig: "x" })}`)
    expect(await at(redirectUris[0]!)).toContain("Bender is invite-only")
    expect(await at(redirectUris[1]!)).toContain("Ink is invite-only")
    // One nobody registered names nothing.
    expect(await at("https://ink.test/other")).toContain("Bender is invite-only")
  })

  it("keeps the app without its request, and tells invited people who invited them", async () => {
    h = createTestHarness()
    const { clientId } = await createApplication(h.ctx, { app: "finca", name: "Finca" })
    const marta = await createUser(h.ctx, { email: "marta@example.com", name: "Marta Díaz" })
    const invite = (token: string, applicationId: string, expiresIn: number) =>
      h.ctx.db.insert(schema.applicationInvitation).values({
        applicationId,
        email: `${token}@example.com`,
        token,
        invitedByUserId: marta.id,
        expiresAt: new Date(Date.now() + expiresIn),
      })
    await invite("good", "finca", 86_400_000)
    await invite("old", "finca", -1000)
    await invite("elsewhere", "colmado", 86_400_000)

    const next = `/continue?client_id=${clientId}`
    const at = (token: string) => render(`/login?${new URLSearchParams({ next, invite: token })}`)
    expect(await at("good")).toContain("Marta Díaz invited you to Finca, so you&#x27;re on the list.")
    for (const token of ["old", "elsewhere", "made-up"]) {
      const html = await at(token)
      expect(html).toContain("Finca is invite-only.")
      expect(html).not.toContain("Marta")
    }
  })

  it("names no app that isn't ours without its request", async () => {
    h = createTestHarness()
    const now = new Date()
    await h.ctx.db.insert(schema.oauthClient).values({
      id: "x",
      clientId: "x",
      name: "Your bank",
      redirectUris: ["https://evil.test/cb"],
      createdAt: now,
      updatedAt: now,
    })
    for (const query of ["next=%2Fcontinue%3Fclient_id%3Dx", "client_id=x"])
      expect(await render(`/login?${query}`)).not.toContain("Your bank")
  })

  it("says why Google sent them back, and never repeats text from the URL", async () => {
    h = createTestHarness({ env: KEYS })
    const { clientId } = await createApplication(h.ctx, { app: "closed", name: "Closed" })
    const query = `client_id=${clientId}&sig=x&exp=9999999999`
    expect(await render(`/login?${query}&error=signup_not_allowed`)).toContain(
      "That email isn&#x27;t on Closed&#x27;s list.",
    )
    const html = await render("/login?error=Call%20555-0100%20now&error_description=Call%20555-0100%20now")
    // What a person reads. The language form's `action` is the page's own URL, query and all.
    expect(html.replace(/<[^>]*>/g, " ")).not.toContain("555")
  })
})

describe("signInErrorText", () => {
  const t = loginCopy.en

  it("stays quiet when they cancelled", () => {
    for (const code of ["access_denied", "AUTH_CANCELLED"]) expect(signInErrorText(t, null, { code })).toBeNull()
  })

  it("says a wrong code is wrong, without the jargon", () => {
    expect(signInErrorText(t, null, { code: "INVALID_OTP", status: 400 })).toMatch(/isn't right/)
  })

  it("keeps the cause next to the fallback", () => {
    expect(signInErrorText(t, null, { code: "invalid_code" })).toBe(`${t.failed} (invalid_code)`)
    expect(signInErrorText(t, null, { status: 502, statusText: "Bad Gateway" }, t.sendFailed)).toBe(
      `${t.sendFailed} (502 Bad Gateway)`,
    )
    expect(signInErrorText(t, null, {})).toBe(t.failed)
  })
})

describe("language", () => {
  const request = (headers: Record<string, string>) => new Request("https://idp.willy.im/login", { headers })

  it("is the person's pick, else the browser's, else English", () => {
    expect(langOf(request({ cookie: "a=b; lang=en", "accept-language": "es" }))).toBe("en")
    expect(langOf(request({ cookie: "xlang=en", "accept-language": "fr, es-419;q=0.8, en;q=0.5" }))).toBe("es")
    expect(langOf(request({ "accept-language": "fr" }))).toBe("en")
    expect(langOf(request({}))).toBe("en")
  })

  it("only remembers a language the page speaks", () => {
    expect(langCookie("es")).toMatch(/^lang=es; Path=\//)
    expect(langCookie("fr; Domain=evil.test")).toBeNull()
    expect(langCookie(null)).toBeNull()
  })
})

it("withoutCallbackError keeps the app's request", () => {
  expect(withoutCallbackError("https://idp.willy.im/login?client_id=a&sig=b&error=x&error_description=y")).toBe(
    "https://idp.willy.im/login?client_id=a&sig=b",
  )
  expect(withoutCallbackError("https://idp.willy.im/login?scope=a%20b")).toBe("https://idp.willy.im/login?scope=a%20b")
})
