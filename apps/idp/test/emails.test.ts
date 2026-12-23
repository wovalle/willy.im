import { describe, expect, it } from "vitest"

import { codeEmail, inviteEmail } from "../app/lib/emails"

const link = "https://idp.willy.im/login/verify?email=ana%40example.com&code=417302"

describe("emails", () => {
  it("the code email speaks the person's language and names the app", () => {
    const es = codeEmail({ lang: "es", app: "Ink", code: "417302", link })
    expect(es.subject).toBe("417302 es tu código para entrar a Ink")
    expect(es.html).toContain('<html lang="es">')
    expect(es.html).toContain("Entrar a Ink</a>")
    expect(es.html).toContain("Vence en 10 minutos.")

    const en = codeEmail({ lang: "en", app: null, code: "417302", link })
    expect(en.subject).toBe("417302 is your code to sign in to Guachi")
    expect(en.html).toContain("Sign in to Guachi</a>")
  })

  it("the invitation says it in both", () => {
    const { subject, html } = inviteEmail({ app: "Ink", link: "https://idp.willy.im/invite/accept?token=t" })
    expect(subject).toBe("Te invitaron a Ink / You're invited to Ink")
    expect(html).toContain("Te invitaron a Ink.")
    expect(html).toContain("invited to Ink. Sign in with your Guachi account.")
    expect(html).toContain('href="https://idp.willy.im/invite/accept?token=t"')
  })

  it("a name or a link can't add markup", () => {
    const app = `<img src=x onerror="alert(1)">`
    for (const { html } of [
      codeEmail({ lang: "en", app, code: "417302", link: `${link}&x="><b>` }),
      inviteEmail({ app, link: `${link}&x="><b>` }),
    ]) {
      expect(html).not.toContain("<img")
      expect(html).not.toContain("<b>")
    }
  })
})
