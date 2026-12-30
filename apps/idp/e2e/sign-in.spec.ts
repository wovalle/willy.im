import { createHash } from "node:crypto"

import type { Page } from "@playwright/test"

import { codeEmail, inviteEmail, renewalEmail } from "~/lib/emails"
import type { LoginCopy } from "~/lib/login-copy"
import { codeMail, COLMADO, expect, FINCA, offline, onPage, press, test } from "./fixtures"

// Every way in ends in the app that asked, for someone who has never been here:
// they get an account, say their name, and agree to what the app will know.

const NAME = "Ana Pérez"

const COLMADO_APP = { name: "Colmado", color: "#2447c4", icon: "/icon/colmado/logo.png" }
const FINCA_APP = { name: "Finca", color: "#6a1f55", icon: "/icon/finca/logo.png" }

test("the icon in an email", async ({ request }) => {
  const icon = await request.get(COLMADO_APP.icon)
  expect(icon.headers()["content-type"]).toBe("image/png")
  expect((await icon.body()).subarray(1, 4).toString()).toBe("PNG")
  // Nothing about a client that isn't one of ours.
  expect((await request.get("/icon/nobody/logo.png")).status()).toBe(404)
})

async function askForCode(page: Page, t: LoginCopy, email: string) {
  await page.getByLabel(t.email).fill(email)
  await press(page, t.sendCode)
  await onPage(page, t.codeSent(email))
}

async function sayName(page: Page, t: LoginCopy) {
  await onPage(page, t.nameHeading)
  await page.getByLabel(t.nameTitle).fill(NAME)
}

async function endsIn(page: Page, app: string, email: string) {
  await expect(page.locator("body")).toHaveText(`Signed in: ${NAME}, ${email}`)
  expect(page.url()).toBe(`${app}/`)
}

test("typing the code", async ({ page, lang, t, shot }) => {
  const email = `code-${lang}@example.com`
  await page.goto(`${COLMADO}/auth/login`)
  await onPage(page, t.hold("Colmado"))
  await shot(page, "login")

  await askForCode(page, t, email)
  await shot(page, "code")
  await page.getByLabel(t.code).fill((await codeMail(email)).code)

  await sayName(page, t)
  await shot(page, "name")
  await press(page, t.nameSave)

  await onPage(page, t.consentHeading("Colmado", NAME, true))
  await shot(page, "consent")
  // Cancelling shares nothing, and there is a way back.
  await press(page, t.cancel)
  await onPage(page, t.cancelled("Colmado"))
  await shot(page, "cancelled")
  await press(page, t.register("Colmado"))
  await press(page, t.enter("Colmado"))
  await endsIn(page, COLMADO, email)

  // Guachi's own address has nothing for them but the way to their apps.
  await page.goto("/")
  await onPage(page, t.appsHeading(NAME))
  await shot(page, "apps")
  await page.getByRole("link", { name: "Colmado" }).click()
  await endsIn(page, COLMADO, email)
})

test("the button in the email, opened in another browser", async ({ page, browser, lang, t, shot }) => {
  const email = `button-${lang}@example.com`
  await page.goto(`${COLMADO}/auth/login`)
  await onPage(page, t.hold("Colmado"))
  await askForCode(page, t, email)

  const context = await browser.newContext()
  await offline(context)
  const other = await context.newPage()
  const mail = codeEmail({ lang, app: COLMADO_APP, ...(await codeMail(email)) })
  await other.setContent(mail.html)
  await shot(other, "code-email")
  await other.getByRole("link").click()

  await sayName(other, t)
  await press(other, t.nameSave)
  await onPage(other, t.consentHeading("Colmado", NAME, true))
  await press(other, t.enter("Colmado"))
  await endsIn(other, COLMADO, email)
})

test("an invitation", async ({ page, baseURL, lang, t, shot }) => {
  const email = `invite-${lang}@example.com`
  const link = `${baseURL}/invite/accept?token=invite-${lang}`
  await page.setContent(inviteEmail({ app: FINCA_APP, invitedBy: "Marta Díaz", link }).html)
  await shot(page, "invite-email")
  await page.getByRole("link").first().click()

  // From here to the code it's the app's own page: no guard, and not his name on the tab.
  await onPage(page, t.holdInvited("Finca", "Marta Díaz"))
  await expect(page).toHaveTitle(`${t.inviteTitle} · Finca`)
  await shot(page, "invite")
  await expect(page.getByLabel(t.email)).toHaveValue(email)
  await askForCode(page, t, email)
  await expect(page.locator("svg[data-door]")).toContainText("Finca")
  await expect(page.locator("svg[data-pose]")).toHaveCount(0)
  await shot(page, "invite-code")
  await page.getByLabel(t.code).fill((await codeMail(email)).code)

  await sayName(page, t)
  await press(page, t.nameSave)
  await onPage(page, t.consentHeading("Finca", NAME, true))
  await press(page, t.enter("Finca"))
  await endsIn(page, FINCA, email)
})

test("someone who isn't on the list", async ({ page, lang, t, shot }) => {
  const email = `stranger-${lang}@example.com`
  await page.goto(`${FINCA}/auth/login`)
  await onPage(page, t.holdListed("Finca"))
  await shot(page, "invite-only")
  await askForCode(page, t, email)
  await page.getByLabel(t.code).fill((await codeMail(email)).code)

  await onPage(page, t.notFoundUser("Finca"))
  await shot(page, "refused")
  // Another email may be on it.
  await askForCode(page, t, `other-${email}`)
})

test("an invitation that expired, and the new one", async ({ page, browser, baseURL, lang, t, shot }) => {
  const email = `vieja-${lang}@example.com`
  await page.goto(`/invite/accept?token=vieja-${lang}`)
  await onPage(page, t.inviteInvalid)
  await shot(page, "invite-expired")
  await press(page, t.inviteAskButton)
  await expect(page.getByRole("heading", { name: t.inviteAsked("Julia Reyes") })).toBeVisible()
  await shot(page, "invite-asked")

  // Whoever invited them signs in from the email, and accepts.
  const context = await browser.newContext()
  await offline(context)
  const inviter = await context.newPage()
  const link = `${baseURL}/invite/renew/vieja-${lang}`
  await inviter.setContent(renewalEmail({ app: FINCA_APP, email, link }).html)
  await shot(inviter, "renewal-email")
  await inviter.getByRole("link").first().click()
  await onPage(inviter, t.hold(null))
  await askForCode(inviter, t, `julia-${lang}@example.com`)
  await inviter.getByLabel(t.code).fill((await codeMail(`julia-${lang}@example.com`)).code)
  await onPage(inviter, t.renewHeading(email, "Finca"))
  await shot(inviter, "renew")
  await press(inviter, t.renewButton)
  await expect(inviter.getByRole("heading", { name: t.renewDone(email) })).toBeVisible()
  await shot(inviter, "renewed")

  // The link they had works again.
  await page.goto(`/invite/accept?token=vieja-${lang}`)
  await onPage(page, t.holdInvited("Finca", "Julia Reyes"))
})

test("the guard moves, except for people who ask for less motion", async ({ page, t }) => {
  const moving = () => page.evaluate(() => document.getAnimations().length)
  await page.goto("/login")
  await onPage(page, t.hold(null))
  expect(await moving()).toBeGreaterThan(3)
  await page.emulateMedia({ reducedMotion: "reduce" })
  expect(await moving()).toBe(0)
})

test("Claude, connecting to an app", async ({ page, request, lang, t, shot }) => {
  const email = `claude-${lang}@example.com`
  const redirect_uri = "https://claude.ai/api/mcp/auth_callback"
  // Claude registers itself, like any MCP client.
  const registered = await request.post("/auth/oauth2/register", {
    data: { client_name: "Claude", redirect_uris: [redirect_uri], token_endpoint_auth_method: "none" },
  })
  const { client_id } = await registered.json()
  const query = new URLSearchParams({
    client_id,
    redirect_uri,
    response_type: "code",
    scope: "openid profile email offline_access",
    resource: "https://colmado.example/mcp",
    state: "e2e",
    code_challenge: createHash("sha256").update("e2e").digest("base64url"),
    code_challenge_method: "S256",
  })

  await page.goto(`/auth/oauth2/authorize?${query}`)
  await onPage(page, t.hold("Claude"))
  await askForCode(page, t, email)
  await page.getByLabel(t.code).fill((await codeMail(email)).code)
  await sayName(page, t)
  await press(page, t.nameSave)

  await onPage(page, t.connectHeading("Claude", "Colmado"))
  await shot(page, "connect")
  await press(page, t.connect("Claude"))
  await page.waitForURL(`${redirect_uri}?*`)
  const answer = new URL(page.url()).searchParams
  expect(answer.get("state")).toBe("e2e")
  expect(answer.get("code")).toBeTruthy()
})

test("Google opens, and will answer here", async ({ page, baseURL, t }) => {
  await page.goto(`${COLMADO}/auth/login`)
  await onPage(page, t.hold("Colmado"))
  await press(page, t.google)
  await page.waitForURL("https://accounts.google.com/**")
  expect(new URL(page.url()).searchParams.get("redirect_uri")).toBe(`${baseURL}/auth/callback/google`)
})

test("the console, with what people connected apart from the apps", async ({ page, lang, t, shot }) => {
  const email = `admin-${lang}@example.com`
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/login")
  await onPage(page, t.hold(null))
  await askForCode(page, t, email)
  await page.getByLabel(t.code).fill((await codeMail(email)).code)

  await expect(page.getByRole("heading", { name: /^Hi\. These are all the apps/ })).toBeVisible()
  const connected = page.getByRole("region", { name: "Claude and other connected programs" })
  await expect(connected.getByRole("listitem").filter({ hasText: "2 people" })).toContainText("Claude")
  await expect(connected.getByRole("listitem").filter({ hasText: "1 person" })).toContainText("Claude Code")
  await shot(page, "applications")
})
