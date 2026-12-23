import { BRAND } from "./brand"
import type { Lang } from "./lang"

/** The emails people get from Guachi: a sign-in code, and an invitation to an app. */

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

const layout = (lang: Lang, body: string) =>
  `<!DOCTYPE html><html lang="${lang}"><head><meta name="viewport" content="width=device-width"></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:0 auto;padding:1.5rem;color:#0a0a0a;">${body}</body></html>`

const button = (href: string, label: string) =>
  `<p><a href="${escapeHtml(href)}" style="display:inline-block;background:#0a0a0a;color:#fafafa;padding:12px 24px;text-decoration:none;border-radius:8px;margin:8px 0;">${escapeHtml(label)}</a></p>`

const small = (text: string) => `<p style="color:#666;font-size:14px;">${escapeHtml(text)}</p>`

const CODE = {
  en: {
    subject: (code: string, to: string) => `${code} is your code to sign in to ${to}`,
    intro: (to: string) => `Your code to sign in to ${to}:`,
    button: (to: string) => `Sign in to ${to}`,
    note: "It expires in 10 minutes. If you didn't ask for it, ignore this email.",
  },
  es: {
    subject: (code: string, to: string) => `${code} es tu código para entrar a ${to}`,
    intro: (to: string) => `Tu código para entrar a ${to}:`,
    button: (to: string) => `Entrar a ${to}`,
    note: "Vence en 10 minutos. Si no lo pediste, ignora este correo.",
  },
} satisfies Record<Lang, unknown>

/** The code to type, and a button that carries it: one email, both ways in. */
export function codeEmail(input: { lang: Lang; app: string | null; code: string; link: string }) {
  const t = CODE[input.lang]
  const to = input.app ?? BRAND
  return {
    subject: t.subject(input.code, to),
    html: layout(
      input.lang,
      `<p>${escapeHtml(t.intro(to))}</p>
      <p style="font-size:1.75rem;font-weight:700;letter-spacing:0.25em;margin:0.5rem 0;">${input.code}</p>
      ${button(input.link, t.button(to))}
      ${small(t.note)}`,
    ),
  }
}

/**
 * In both languages: whoever sends an invitation is often an agent, and nothing
 * says which one the invited person reads.
 */
export function inviteEmail(input: { app: string; link: string }) {
  const { app } = input
  return {
    subject: `Te invitaron a ${app} / You're invited to ${app}`,
    html: layout(
      "es",
      `<p>${escapeHtml(`Te invitaron a ${app}. Entra con tu cuenta ${BRAND}. Si no tienes, la creamos con este correo.`)}</p>
      <p lang="en">${escapeHtml(`You're invited to ${app}. Sign in with your ${BRAND} account. If you don't have one, we'll create it with this email.`)}</p>
      ${button(input.link, "Aceptar / Accept")}
      ${small("La invitación vence en 7 días. Si no la esperabas, ignora este correo.")}
      <div lang="en">${small("The invitation expires in 7 days. If you weren't expecting it, ignore this email.")}</div>`,
    ),
  }
}
