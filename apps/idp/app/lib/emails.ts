import { BRAND } from "./brand"
import type { Lang } from "./lang"

/** The emails people get from the guard at an app's door: a sign-in code, and an invitation. */

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** `from` under the app's name: it is the app they are entering. */
export function sender(from: string, app: string | null): string {
  const address = /<([^<>]+)>/.exec(from)?.[1] ?? from
  return app ? `"${app.replace(/["\\<>\p{Cc}]/gu, "")}" <${address}>` : from
}

const layout = (lang: Lang, body: string) =>
  `<!DOCTYPE html><html lang="${lang}"><head><meta name="viewport" content="width=device-width"></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:0 auto;padding:1.5rem;color:#101830;">${body}</body></html>`

const button = (href: string, label: string) =>
  `<p><a href="${escapeHtml(href)}" style="display:inline-block;background:#23315e;color:#fff;padding:12px 24px;text-decoration:none;border-radius:8px;margin:8px 0;">${escapeHtml(label)}</a></p>`

const small = (text: string) => `<p style="color:#666;font-size:14px;">${escapeHtml(text)}</p>`

const SIGNED = {
  en: (app: string) => `${BRAND}, the guard at ${app}'s door`,
  es: (app: string) => `El ${BRAND}, en la puerta de ${app}`,
} satisfies Record<Lang, unknown>

const CODE = {
  en: {
    subject: (code: string, app: string | null) => (app ? `${code} is your code to enter ${app}` : `${code} is your code`),
    intro: (app: string | null) => `Here's your code${app ? ` to enter ${app}` : ""}:`,
    button: (app: string | null) => (app ? `Enter ${app}` : "Enter"),
    how: "Type it where I asked you for it, or press this button:",
    note: "It expires in 10 minutes. Don't share it. If you didn't ask for it, ignore this email.",
  },
  es: {
    subject: (code: string, app: string | null) =>
      app ? `${code} es tu código para entrar a ${app}` : `${code} es tu código`,
    intro: (app: string | null) => `Este es tu código${app ? ` para entrar a ${app}` : ""}:`,
    button: (app: string | null) => (app ? `Entrar a ${app}` : "Entrar"),
    how: "Escríbelo donde te lo pedí, o toca este botón:",
    note: "Vence en 10 minutos. No lo compartas. Si no lo pediste, ignora este correo.",
  },
} satisfies Record<Lang, unknown>

/** The code to type, and a button that carries it: one email, both ways in. */
export function codeEmail(input: { lang: Lang; app: string | null; code: string; link: string }) {
  const { lang, app } = input
  const t = CODE[lang]
  return {
    subject: t.subject(input.code, app),
    html: layout(
      lang,
      `<p>${escapeHtml(t.intro(app))}</p>
      <p style="font-size:1.75rem;font-weight:700;letter-spacing:0.25em;margin:0.5rem 0;">${input.code}</p>
      <p>${escapeHtml(t.how)}</p>
      ${button(input.link, t.button(app))}
      <p>${escapeHtml(app ? SIGNED[lang](app) : lang === "es" ? `El ${BRAND}` : BRAND)}</p>
      ${small(t.note)}`,
    ),
  }
}

/**
 * In both languages: whoever sends an invitation is often an agent, and nothing
 * says which one the invited person reads.
 */
export function inviteEmail(input: { app: string; invitedBy: string | null; link: string }) {
  const { app, invitedBy } = input
  const es = `${invitedBy ? `${invitedBy} te invitó` : "Te invitaron"} a ${app} y ya estás en la lista. Entra con esta misma dirección de correo y te dejo pasar.`
  const en = `${invitedBy ? `${invitedBy} invited you` : "You're invited"} to ${app}, and you're on the list. Enter with this same email address and I'll let you in.`
  return {
    subject: `Te invitaron a ${app} / You're invited to ${app}`,
    html: layout(
      "es",
      `<p>${escapeHtml(es)}</p>
      <p lang="en">${escapeHtml(en)}</p>
      ${button(input.link, `Entrar a ${app} / Enter ${app}`)}
      <p>${escapeHtml(SIGNED.es(app))}<br><span lang="en">${escapeHtml(SIGNED.en(app))}</span></p>
      ${small("La invitación vence en 7 días. Si no la esperabas, ignora este correo.")}
      <div lang="en">${small("The invitation expires in 7 days. If you weren't expecting it, ignore this email.")}</div>`,
    ),
  }
}
