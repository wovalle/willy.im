import type { Page } from "@playwright/test"

import type { LoginCopy } from "~/lib/login-copy"
import { codeMail, expect, onPage, press, test } from "./fixtures"

// The pages the flows in sign-in.spec.ts don't stop at, for their pictures.

/** Signs in on Guachi's own address, and waits for where that leaves them. */
async function signIn(page: Page, t: LoginCopy, email: string) {
  await page.goto("/login")
  await onPage(page, t.hold(null))
  await page.getByLabel(t.email).fill(email)
  await press(page, t.sendCode)
  await onPage(page, t.codeSent(email))
  await page.getByLabel(t.code).fill((await codeMail(email)).code)
  await page.waitForURL((url) => !url.pathname.startsWith("/login"))
}

/** Opens `path` and waits until it answers. */
async function open(page: Page, path: string) {
  await page.goto(path)
  await expect(page.locator("h1").first()).toBeVisible()
  await page.waitForLoadState("networkidle")
}

test("someone with a few apps", async ({ page, lang, t, shot }) => {
  await signIn(page, t, `carla-${lang}@example.com`)
  await onPage(page, t.appsHeading("Carla Peña"))
  await shot(page, "home")
  await open(page, "/account")
  await shot(page, "account")
  await open(page, "/name")
  await shot(page, "rename")
  await open(page, "/link/discord")
  await shot(page, "discord")
})

test("someone with no apps yet", async ({ page, lang, t, shot }) => {
  await signIn(page, t, `nuevo-${lang}@example.com`)
  await expect(page.getByRole("heading", { name: t.appsNone("Pedro Marte") })).toBeVisible()
  await shot(page, "home-empty")
})

test("dead ends", async ({ page, shot }) => {
  await open(page, "/login")
  await shot(page, "login-plain")
  await open(page, "/nothing-here")
  await shot(page, "not-found")
  await open(page, "/invite/accept?token=made-up")
  await shot(page, "invite-dead")
  await open(page, "/login/verify?email=ana%40example.com&code=000000")
  await expect(page.getByRole("alert").first()).toBeVisible()
  await shot(page, "link-dead")
})

test("the console", async ({ page, lang, t, shot }) => {
  test.skip(lang === "es", "The console is in English")
  await signIn(page, t, `admin-${lang}@example.com`)
  await open(page, "/")
  await shot(page, "admin-home")
  await page.locator('[aria-controls="register-application"]').click()
  await shot(page, "admin-add-app")
  await open(page, "/apps/taller")
  await shot(page, "admin-app")
  for (const section of ["members", "access", "workspaces", "keys", "activity"]) {
    await open(page, `/apps/taller?section=${section}`)
    await shot(page, `admin-app-${section}`)
    const adder = page.locator("summary").filter({ hasText: /^(Add a member|Create a key)$/ })
    if (await adder.count()) {
      await adder.click()
      await shot(page, `admin-app-${section}-add`)
    }
  }
  await open(page, "/users")
  await shot(page, "admin-people")
  await open(page, "/users/luis")
  await shot(page, "admin-person")
  await open(page, "/account")
  await shot(page, "admin-account")
})
