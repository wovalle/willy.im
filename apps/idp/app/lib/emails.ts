import { PLAIN_DOOR } from "./app-icon"
import { BRAND } from "./brand"
import type { Lang } from "./lang"

/**
 * The emails an app sends through us: a sign-in code, an invitation, and the ask
 * to renew one. Each is the app's own, with its name, icon and color, and never
 * mentions us. Tables, inline styles and one PNG, because that is what every mail
 * app draws the same: Gmail drops SVG and Outlook drops rounded corners, and both
 * still read well.
 */

/** Who an email comes from. */
export type EmailApp = {
  name: string
  color: string | null
  /** The path of its icon (lib/app-icon.ts), or null: then, its initial. */
  icon: string | null
}

/** Signing in to no app at all, only to the page with yours: the one email of our own. */
const OURSELVES: EmailApp = { name: BRAND, color: null, icon: "/email/guachi.png" }

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** `from` under the app's name. The address stays: it is the one we can send from. */
export function sender(from: string, app: string | null): string {
  const address = /<([^<>]+)>/.exec(from)?.[1] ?? from
  return app ? `"${app.replace(/["\\<>\p{Cc}]/gu, "")}" <${address}>` : from
}

const INK = "#101830"
const SOFT = "#5b6478"
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"

type Shell = {
  lang: Lang
  /** What the inbox shows after the subject. */
  preview: string
  app: EmailApp
  /** Where its icon is served from. */
  origin: string
  body: string
}

const row = (html: string, padding = "0 0 16px") => `<tr><td style="padding:${padding};">${html}</td></tr>`

/** An app's icon and its name, as the head of its email. */
function letterhead(app: EmailApp, origin: string) {
  const color = app.color ?? PLAIN_DOOR
  const icon = app.icon
    ? `<img src="${escapeHtml(origin + app.icon)}" width="44" height="44" alt="" style="display:block;border:0;border-radius:11px;background:${color};">`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="44" height="44" align="center" bgcolor="${color}" style="border-radius:11px;background:${color};color:#ffffff;font-size:20px;line-height:44px;font-weight:700;${FONT}">${escapeHtml([...app.name][0]!.toUpperCase())}</td></tr></table>`
  return row(
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding-right:12px;">${icon}</td><td style="font-size:17px;line-height:22px;font-weight:700;color:${INK};${FONT}">${escapeHtml(app.name)}</td></tr></table>`,
    "0 0 22px",
  )
}

const shell = ({ lang, preview, app, origin, body }: Shell) => `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background:#ffffff;color:${INK};${FONT}">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:28px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:460px;text-align:left;font-size:16px;line-height:24px;color:${INK};${FONT}">
${letterhead(app, origin)}
${body}
</table>
</td></tr></table>
</body></html>`

const heading = (text: string) =>
  row(`<h1 style="margin:0;font-size:22px;line-height:29px;font-weight:700;color:${INK};">${escapeHtml(text)}</h1>`, "0 0 10px")

const paragraph = (text: string, lang?: Lang) =>
  row(`<p style="margin:0;"${lang ? ` lang="${lang}"` : ""}>${escapeHtml(text)}</p>`)

const button = (app: EmailApp, href: string, label: string) =>
  row(
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${app.color ?? PLAIN_DOOR}" style="border-radius:10px;background:${app.color ?? PLAIN_DOOR};"><a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 26px;font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;${FONT}">${escapeHtml(label)}</a></td></tr></table>`,
    "8px 0 24px",
  )

const small = (text: string, lang?: Lang) =>
  row(
    `<p style="margin:0;font-size:13px;line-height:19px;color:${SOFT};"${lang ? ` lang="${lang}"` : ""}>${escapeHtml(text)}</p>`,
    "0 0 6px",
  )

/** The same again, for whoever reads English: after a line, with a link of its own. */
const inEnglish = (app: EmailApp, href: string, title: string, text: string, label: string) =>
  row(
    `<div lang="en" style="border-top:1px solid #dfe4ee;padding-top:20px;font-size:14px;line-height:21px;color:${SOFT};"><strong style="color:${INK};">${escapeHtml(title)}</strong><br>${escapeHtml(text)}<br><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 0;color:${app.color ?? PLAIN_DOOR};font-weight:600;">${escapeHtml(label)}</a></div>`,
    "18px 0 0",
  )

const originOf = (link: string) => new URL(link).origin

const CODE = {
  en: {
    subject: (code: string, app: string | null) => (app ? `${code} is your code to enter ${app}` : `${code} is your code`),
    title: (app: string) => `${app} wants to know who you are`,
    intro: "This is your code to enter:",
    button: (app: string | null) => (app ? `Enter ${app}` : "Enter"),
    how: "Type it on the page where you asked for it, or press the button.",
    note: "It expires in 10 minutes. Don't share it with anyone. If you didn't ask for it, ignore this email.",
  },
  es: {
    subject: (code: string, app: string | null) =>
      app ? `${code} es tu código para entrar a ${app}` : `${code} es tu código`,
    title: (app: string) => `${app} quiere saber quién eres`,
    intro: "Este es tu código para entrar:",
    button: (app: string | null) => (app ? `Entrar a ${app}` : "Entrar"),
    how: "Escríbelo en la página donde lo pediste, o toca el botón.",
    note: "Vence en 10 minutos. No lo compartas con nadie. Si no lo pediste, ignora este correo.",
  },
} satisfies Record<Lang, unknown>

/** The code to type, and a button that carries it: one email, both ways in. */
export function codeEmail(input: { lang: Lang; app: EmailApp | null; code: string; link: string }) {
  const { lang, code, link } = input
  const app = input.app ?? OURSELVES
  const name = input.app?.name ?? null
  const t = CODE[lang]
  return {
    subject: t.subject(code, name),
    html: shell({
      lang,
      preview: t.how,
      app,
      origin: originOf(link),
      body: [
        heading(t.title(app.name)),
        paragraph(t.intro),
        row(
          `<div style="padding:16px 0;border-radius:12px;background:#eef1f8;text-align:center;font-size:34px;line-height:40px;font-weight:700;letter-spacing:8px;text-indent:8px;color:${INK};">${escapeHtml(code)}</div>`,
          "0 0 16px",
        ),
        paragraph(t.how),
        button(app, link, t.button(name)),
        small(t.note),
      ].join("\n"),
    }),
  }
}

/**
 * In both languages: whoever sends an invitation is often an agent, and nothing
 * says which one the invited person reads.
 */
export function inviteEmail(input: { app: EmailApp; invitedBy: string | null; link: string }) {
  const { app, invitedBy, link } = input
  const { name } = app
  const es = `${invitedBy ? `${invitedBy} te envió` : "Te enviaron"} una invitación a ${name}`
  const en = `${invitedBy ? `${invitedBy} sent you` : "You got"} an invitation to ${name}`
  return {
    subject: `Invitación a ${name} / Invitation to ${name}`,
    html: shell({
      lang: "es",
      preview: `${es}.`,
      app,
      origin: originOf(link),
      body: [
        heading(es),
        paragraph(`${name} quiere saber quién eres. Entra con este mismo correo para confirmarlo.`),
        button(app, link, `Entrar a ${name}`),
        small("Vence en 7 días. Si no la esperabas, ignora este correo."),
        inEnglish(app, link, en, `${name} wants to know who you are. Enter with this same email to confirm it. It expires in 7 days. If you weren't expecting it, ignore this email.`, `Enter ${name}`),
      ].join("\n"),
    }),
  }
}

/** To whoever invited someone whose invitation expired, when that person asks for a new one. */
export function renewalEmail(input: { app: EmailApp; email: string; link: string }) {
  const { app, email, link } = input
  const { name } = app
  return {
    subject: `${email} necesita una invitación nueva a ${name} / needs a new invitation to ${name}`,
    html: shell({
      lang: "es",
      preview: "La que tenía venció. Si aceptas, le llega una nueva.",
      app,
      origin: originOf(link),
      body: [
        heading(`${email} necesita una invitación nueva a ${name}`),
        paragraph("La que tenía venció. Si aceptas, le llega una nueva a ese mismo correo."),
        button(app, link, "Revisar y enviar"),
        small("Si no conoces a esta persona, ignora este correo y no entra nadie."),
        inEnglish(app, link, `${email} needs a new invitation to ${name}`, "Theirs expired. If you accept, a new one goes to that same email. If you don't know this person, ignore this email and nobody gets in.", "Review and send"),
      ].join("\n"),
    }),
  }
}
