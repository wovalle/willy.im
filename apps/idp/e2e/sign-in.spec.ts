import { createHash } from "node:crypto"

import type { Page } from "@playwright/test"

import { codeEmail, inviteEmail } from "~/lib/emails"
import type { LoginCopy } from "~/lib/login-copy"
import { codeMail, COLMADO, expect, FINCA, offline, onPage, press, test } from "./fixtures"

// Every way in ends in the app that asked, for someone who has never been here:
// they get an account, say their name, and agree to what the app will know.

const NAME = "Ana Pérez"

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

  await onPage(page, t.consentHeading("Colmado", NAME, false, true))
  await shot(page, "consent")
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
  const mail = codeEmail({ lang, app: "Colmado", ...(await codeMail(email)) })
  await other.setContent(mail.html)
  await shot(other, "code-email")
  await other.getByRole("link").click()

  await sayName(other, t)
  await press(other, t.nameSave)
  await onPage(other, t.consentHeading("Colmado", NAME, false, true))
  await press(other, t.enter("Colmado"))
  await endsIn(other, COLMADO, email)
})

test("an invitation", async ({ page, baseURL, lang, t, shot }) => {
  const email = `invite-${lang}@example.com`
  const link = `${baseURL}/invite/accept?token=invite-${lang}`
  await page.setContent(inviteEmail({ app: "Finca", invitedBy: "Marta Díaz", link }).html)
  await shot(page, "invite-email")
  await page.getByRole("link").click()

  await onPage(page, t.holdInvited("Finca", "Marta Díaz"))
  await shot(page, "invite")
  await expect(page.getByLabel(t.email)).toHaveValue(email)
  await askForCode(page, t, email)
  await expect(page.getByRole("button", { name: t.enter("Finca"), exact: true })).toBeVisible()
  await page.getByLabel(t.code).fill((await codeMail(email)).code)

  await sayName(page, t)
  await press(page, t.nameSave)
  await onPage(page, t.consentHeading("Finca", NAME, false, true))
  await press(page, t.enter("Finca"))
  await endsIn(page, FINCA, email)
})

test("someone who isn't on the list", async ({ page, lang, t, shot }) => {
  const email = `stranger-${lang}@example.com`
  await page.goto(`${FINCA}/auth/login`)
  await onPage(page, t.holdInviteOnly("Finca"))
  await shot(page, "invite-only")
  await askForCode(page, t, email)
  await page.getByLabel(t.code).fill((await codeMail(email)).code)

  await onPage(page, t.notOnList("Finca"))
  await shot(page, "refused")
  // Another email may be on it.
  await askForCode(page, t, `other-${email}`)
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

  await expect(page.getByRole("heading", { name: "Applications", exact: true })).toBeVisible()
  const connected = page.getByRole("region", { name: "Connected by people" })
  // People, then connections that still work.
  await expect(connected.getByRole("row", { name: /^Claude claude\.ai 2 3 / })).toBeVisible()
  await expect(connected.getByRole("row", { name: /^Claude Code claude\.ai 1 1 / })).toBeVisible()
  await shot(page, "applications")
})
