import { afterEach, describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createRoutesStub } from "react-router"

import { langCookie, langOf } from "../app/lib/lang"
import { loginCopy, signInErrorText } from "../app/lib/login-copy"
import { withoutCallbackError } from "../app/lib/oauth-query"
import * as login from "../app/routes/login"
import { createApplication } from "./helpers/fixtures"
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
    expect(html).toContain("Entra a Ink")
    expect(html).toContain("Continuar con Google")
    expect(html).toContain("Si no tienes, la creamos al entrar.")
  })

  it("doesn't promise an account on an invite-only app", async () => {
    h = createTestHarness()
    const { clientId } = await createApplication(h.ctx, { app: "closed", name: "Closed" })
    const html = await render(`/login?client_id=${clientId}&sig=x&exp=9999999999`)
    expect(html).toContain("Closed is invite-only.")
    expect(html).not.toContain("we&#x27;ll create it")
  })

  it("says why Google sent them back, and never repeats text from the URL", async () => {
    h = createTestHarness({ env: KEYS })
    const { clientId } = await createApplication(h.ctx, { app: "closed", name: "Closed" })
    const query = `client_id=${clientId}&sig=x&exp=9999999999`
    expect(await render(`/login?${query}&error=signup_not_allowed`)).toContain(
      "Closed is invite-only, and that email isn&#x27;t invited.",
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
