import { mkdirSync, writeFileSync } from "node:fs"
import { codeEmail, inviteEmail, renewalEmail } from "~/lib/emails"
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

test("mails", async ({ page, request, lang, shot }) => {
  test.skip(lang === "en")
  const link = "http://localhost:5173/"
  const app = (id: string, name: string, color: string) => ({ name, color, icon: `/icon/${id}/logo.png` })
  const bender = app("bender", "Bender", "#31405f"), kasso = app("kasso", "Kasso", "#6a1f55"), lagom = app("lagom", "Lagom", "#8a3a24")
  const ink = { ...app("bender", "Ink", "#2447c4"), icon: "/icon/bender/logo.png?host=ink.willy.im" }
  mkdirSync(`${import.meta.dirname}/mails`, { recursive: true })
  for (const a of [bender, kasso, lagom, ink]) writeFileSync(`${import.meta.dirname}/mails/${a.name.toLowerCase()}.png`, await (await request.get(a.icon)).body())
  const mails = {
    "mail-code": codeEmail({ lang: "es", app: bender, code: "123456", link }),
    "mail-code-en": codeEmail({ lang: "en", app: ink, code: "123456", link }),
    "mail-invite": inviteEmail({ app: kasso, invitedBy: "Marta Díaz", link }),
    "mail-renewal": renewalEmail({ app: lagom, email: "ana@example.com", link }),
    "mail-ours": codeEmail({ lang: "es", app: null, code: "123456", link }),
    "mail-initial": codeEmail({ lang: "es", app: { name: "Taller", color: null, icon: null }, code: "123456", link }),
  }
  await page.goto("/login")
  for (const [name, mail] of Object.entries(mails)) {
    await page.setContent(mail.html, { waitUntil: "networkidle" })
    await shot(page, name)
  }
})

test("kasso invites", async ({ page, t, shot }) => {
  await page.goto("/invite/accept?token=real-k")
  await onPage(page, t.holdInvited("Kasso", "Marta Díaz"))
  await shot(page, "k-invite")
  await press(page, t.sendCode)
  await onPage(page, t.codeSent("ana@example.com"))
  await shot(page, "k-invite-code")
  await page.goto("/invite/accept?token=real-old")
  await onPage(page, t.inviteInvalid)
  await shot(page, "k-invite-expired")
})
