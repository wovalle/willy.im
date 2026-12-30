import { describe, expect, it } from "vitest"

import { codeEmail, inviteEmail, renewalEmail, sender } from "../app/lib/emails"

const INK = { name: "Ink", color: "#2447c4", icon: "/icon/bender/logo.png?host=ink.willy.im&v=1" }
const link = "https://idp.willy.im/login/verify?email=ana%40example.com&code=417302"

describe("emails", () => {
  it("the code email speaks the person's language and names the app", () => {
    const es = codeEmail({ lang: "es", app: INK, code: "417302", link })
    expect(es.subject).toBe("417302 es tu código para entrar a Ink")
    expect(es.html).toContain('<html lang="es">')
    expect(es.html).toContain("Ink quiere saber quién eres</h1>")
    expect(es.html).toContain("Entrar a Ink</a>")
    expect(es.html).toContain("Vence en 10 minutos.")

    const en = codeEmail({ lang: "en", app: null, code: "417302", link })
    expect(en.subject).toBe("417302 is your code")
    expect(en.html).toContain("Enter</a>")
  })

  it("the invitation says it in both", () => {
    const { subject, html } = inviteEmail({
      app: INK,
      invitedBy: "Marta",
      link: "https://idp.willy.im/invite/accept?token=t",
    })
    expect(subject).toBe("Invitación a Ink / Invitation to Ink")
    expect(html).toContain("Marta te envió una invitación a Ink")
    expect(html).toContain("Marta sent you an invitation to Ink")
    expect(html).toContain('href="https://idp.willy.im/invite/accept?token=t"')
  })

  it("an invitation from nobody in particular says so", () => {
    const { html } = inviteEmail({ app: INK, invitedBy: null, link })
    expect(html).toContain("Te enviaron una invitación a Ink")
    expect(html).toContain("You got an invitation to Ink")
  })

  it("are the app's own: its icon and its color, and nothing about us", () => {
    for (const { subject, html } of [
      codeEmail({ lang: "es", app: INK, code: "417302", link }),
      codeEmail({ lang: "en", app: INK, code: "417302", link }),
      inviteEmail({ app: INK, invitedBy: "Marta", link }),
      renewalEmail({ app: INK, email: "ana@example.com", link }),
    ]) {
      expect(html).toContain('<img src="https://idp.willy.im/icon/bender/logo.png?host=ink.willy.im&#38;v=1"')
      expect(html).toContain('<td bgcolor="#2447c4"')
      expect(subject + html).not.toMatch(/guachi/i)
    }
  })

  it("an app with no logo has its initial", () => {
    const { html } = codeEmail({ lang: "en", app: { name: "óleo", color: null, icon: null }, code: "417302", link })
    expect(html).not.toContain("<img")
    expect(html).toContain(">Ó</td>")
  })

  it("only signing in to no app comes from us", () => {
    const { html } = codeEmail({ lang: "en", app: null, code: "417302", link })
    expect(html).toContain('<img src="https://idp.willy.im/email/guachi.png"')
    expect(html).toContain("Guachi wants to know who you are</h1>")
  })

  it("come from the app, whose name can't change the address", () => {
    expect(sender("Guachi <noreply@emails.test>", "Ink")).toBe('"Ink" <noreply@emails.test>')
    expect(sender("Guachi <noreply@emails.test>", null)).toBe("Guachi <noreply@emails.test>")
    expect(sender("noreply@emails.test", 'A" <a@evil.test>\r\nBcc: b')).toBe('"A a@evil.testBcc: b" <noreply@emails.test>')
  })

  it("a name or a link can't add markup", () => {
    const name = `<img src=x onerror="alert(1)">`
    const app = { name, color: null, icon: null }
    for (const { html } of [
      codeEmail({ lang: "en", app, code: "417302", link: `${link}&x="><b>` }),
      inviteEmail({ app, invitedBy: name, link: `${link}&x="><b>` }),
      renewalEmail({ app, email: name, link: `${link}&x="><b>` }),
    ]) {
      expect(html).not.toContain("<img src=x")
      expect(html).not.toContain("<b>")
    }
  })
})
