import { describe, expect, it } from "vitest"

import { codeEmail, inviteEmail, renewalEmail, sender } from "../app/lib/emails"

const link = "https://idp.willy.im/login/verify?email=ana%40example.com&code=417302"

describe("emails", () => {
  it("the code email speaks the person's language and names the app", () => {
    const es = codeEmail({ lang: "es", app: "Ink", code: "417302", link })
    expect(es.subject).toBe("417302 es tu código para entrar a Ink")
    expect(es.html).toContain('<html lang="es">')
    expect(es.html).toContain("Entrar a Ink</a>")
    expect(es.html).toContain("Vence en 10 minutos.")

    const en = codeEmail({ lang: "en", app: null, code: "417302", link })
    expect(en.subject).toBe("417302 is your code")
    expect(en.html).toContain("Enter</a>")
  })

  it("the invitation says it in both", () => {
    const { subject, html } = inviteEmail({
      app: "Ink",
      invitedBy: "Marta",
      link: "https://idp.willy.im/invite/accept?token=t",
    })
    expect(subject).toBe("Invitación a Ink / Invitation to Ink")
    expect(html).toContain("Marta te envió una invitación a Ink")
    expect(html).toContain("Marta sent you an invitation to Ink.")
    expect(html).toContain('href="https://idp.willy.im/invite/accept?token=t"')
  })

  it("an invitation from nobody in particular says so", () => {
    const { html } = inviteEmail({ app: "Ink", invitedBy: null, link })
    expect(html).toContain("Te enviaron una invitación a Ink")
    expect(html).toContain("You got an invitation to Ink.")
  })

  it("the guard's picture comes from where the link goes", () => {
    const { html } = codeEmail({ lang: "en", app: null, code: "417302", link })
    expect(html).toContain('<img src="https://idp.willy.im/email/guachi.png"')
  })

  it("come from the app, whose name can't change the address", () => {
    expect(sender("Guachi <noreply@emails.test>", "Ink")).toBe('"Ink" <noreply@emails.test>')
    expect(sender("Guachi <noreply@emails.test>", null)).toBe("Guachi <noreply@emails.test>")
    expect(sender("noreply@emails.test", 'A" <a@evil.test>\r\nBcc: b')).toBe('"A a@evil.testBcc: b" <noreply@emails.test>')
  })

  it("a name or a link can't add markup", () => {
    const app = `<img src=x onerror="alert(1)">`
    for (const { html } of [
      codeEmail({ lang: "en", app, code: "417302", link: `${link}&x="><b>` }),
      inviteEmail({ app, invitedBy: app, link: `${link}&x="><b>` }),
      renewalEmail({ app, email: app, link: `${link}&x="><b>` }),
    ]) {
      expect(html).not.toContain("<img src=x")
      expect(html).not.toContain("<b>")
    }
  })
})
