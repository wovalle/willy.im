import { codeMail, onPage, press, test } from "./fixtures"
test("real", async ({ page, t, lang, shot }) => {
  test.skip(lang === "es")
  const email = "admin-en@example.com"
  await page.goto("/login?next=/name")
  await onPage(page, t.hold(null))
  await page.getByLabel(t.email).fill(email)
  await press(page, t.sendCode)
  await onPage(page, t.codeSent(email))
  await page.getByLabel(t.code).fill((await codeMail(email)).code)
  await onPage(page, t.nameHeading)
  await page.getByLabel(t.nameTitle).fill("Willy")
  await press(page, t.nameSave)
  await page.waitForURL((u) => u.pathname === "/")
  await page.waitForLoadState("networkidle")
  await shot(page, "willy-home")
})
