import { BRAND } from "./brand"
import type { Lang } from "./lang"

/** What a failed sign-in left us to explain: Better Auth's error, or a callback's `?error=`. */
export type SignInError = { code?: string; error?: string; status?: number; statusText?: string }

/** How a person is spoken to: by their first name. */
export const first = (name: string | null) => name?.trim().split(/\s+/)[0] || null

// The guard's lines, in the first person, are the headings.
const en = {
  title: "Enter",
  hold: (app: string | null) =>
    app
      ? `Hold on, I'm ${BRAND}. Before you go into ${app}, I need to know who you are.`
      : `Hi, I'm ${BRAND}. Tell me who you are, and I'll show you your apps.`,
  holdInviteOnly: (app: string) => `${app} is invite-only. Which email were you invited with?`,
  holdInvited: (app: string, by: string | null) =>
    `${by ? `${by} invited you` : "You're invited"} to ${app}, so you're on the list. I just need to check it's you.`,
  notOnList: (app: string | null) =>
    `That email isn't on ${app ? `${app}'s` : "the"} list. Use the one you were invited with, or ask to have this one invited.`,
  firstTime: (google: boolean) => `First time? Use ${google ? "Google or " : ""}your email.`,
  google: "Continue with Google",
  or: "or",
  email: "Your email",
  emailPlaceholder: "ana@example.com",
  sendCode: "Email me a code",
  passkey: "Use my fingerprint, face or PIN",
  codeSent: (email: string) => `I sent a code to ${email}. What is it?`,
  code: "6-digit code",
  confirmCode: "Confirm code",
  enter: (app: string | null) => (app ? `Enter ${app}` : "Enter"),
  resend: "Send another code",
  resent: "Another code is on its way.",
  spam: "Not there? Check your spam folder.",
  otherEmail: "Use a different email",
  expired: (app: string | null) =>
    `Your sign-in request from ${app ?? "the app"} expired. Sign in here, then start again from ${app ?? "the app"}.`,
  failed: "We couldn't sign you in. Try again.",
  sendFailed: "We couldn't send the code. Try again.",
  googleUnconfirmed:
    "Google can't confirm that email is yours. Get a code by email this time, then connect Google in your account.",
  tooSlow: "That took too long. Try again.",
  tooMany: "Too many tries. Wait a minute and try again.",
  wrongCode: "That code isn't right. Check it and try again.",
  codeExpired: "That code expired. Ask for another one.",
  codeSpent: "Too many tries with that code. Ask for another one.",
  signingIn: "One moment.",
  linkFailed: "This link didn't let you in.",
  linkSpent: "The link expired or was already used.",
  signInAgain: "Try again",
  newCode: "Get a new code",
  back: (host: string) => `You'll go back to ${host}`,

  consentTitle: "Enter",
  consentHeading: (app: string, name: string | null, known: boolean, shares: boolean) => {
    const who = first(name)
    const hello = known ? `Hi${who ? `, ${who}` : ""}. I know you already.` : `All set${who ? `, ${who}` : ""}.`
    return `${hello} ${shares ? `${app} will know this about you.` : `${app} will only know it's you.`} Shall I open?`
  },
  sameEmail: "Next time, use this same email, here and in the other apps I look after.",
  shareName: "Your name",
  shareEmail: "Your email",
  sharePicture: "Your picture",
  fromAccount: "The one below",
  cancel: "Cancel",
  changeAccount: (name: string | null) => (first(name) ? `I'm not ${first(name)}` : "That's not me"),
  connectHeading: (client: string, app: string) => `${client} wants to connect to ${app}`,
  connectFrom: "Requested by",
  thisComputer: "an app on this computer",
  connectAsYou: (app: string) => `It can use ${app} as you`,
  connectReach: "See and change whatever you can there.",
  connectReachAway: "See and change whatever you can there, also when you're away.",
  connectAlso: (what: string) => `It will also know your ${what}.`,
  connect: (client: string) => `Connect ${client}`,
  what: { name: "name", email: "email", both: "name and email" },
  consentExpired: (app: string) => `This request expired. Go back to ${app} and start again.`,

  nameTitle: "Your name",
  nameHeading: "Thanks, now I know it's you. What's your name?",
  renameHeading: "What name should people see in your apps?",
  nameIntro: (app: string | null) =>
    `This is how you'll appear in ${app ? `${app} and the other apps` : "the apps"} you enter with this email.`,
  nameSave: "Continue",
  nameSaved: (app: string | null) =>
    `Your name is saved, but your sign-in request expired. Go back to ${app ?? "the app"} and sign in again.`,
  nameFailed: "We couldn't save your name. Try again.",

  inviteTitle: "Invitation",
  inviteExpired: "Your invitation expired. Ask whoever invited you to send another one.",
  inviteInvalid:
    "This invitation no longer works. It was already used, or there's a newer one in your email. If you never used it, ask for another one.",

  appsTitle: "Your apps",
  appsHeading: (name: string | null) => `Hi${first(name) ? `, ${first(name)}` : ""}. These are your apps. Which one do I open?`,
  appsNone: (name: string | null, email: string) =>
    `Hi${first(name) ? `, ${first(name)}` : ""}. You have no apps yet. Open the address of the one you want, or ask whoever runs it to invite ${email}.`,
  addPasskey: "Set up fingerprint, face or PIN",
  passkeyAdded: "Done. Next time, use your fingerprint, face or PIN.",
  passkeyFailed: "We couldn't save it. Try again.",
  account: "Your account",
  signOut: "Sign out",

  accountTitle: "Your account",
  accountName: "Your name",
  accountNameHint: "The name people see in the apps you enter.",
  save: "Save",
  passkeysTitle: "Fingerprint, face or PIN",
  passkeysHint: "Enter without waiting for a code. Your device may call it a passkey.",
  passkeyName: "Name of this device",
  passkeyNamePlaceholder: "For example, my phone",
  passkeyUnnamed: "No name",
  passkeyNew: "Set it up",
  passkeyRemove: (name: string) => `Remove ${name}`,
  googleHint: "Enter with your Google account, without waiting for a code.",
  googleConnected: "Connected",
  googleConnect: "Connect Google",
  googleTaken: "That Google account belongs to someone else here. Pick another one.",
  googleUnverified: "Google hasn't confirmed the email of that account. Confirm it with Google, then try again.",
  googleFailed: "Google didn't finish connecting. Try again.",

  discordTitle: "Connect Discord",
  discordAsk: "Do you write to an app from Discord? Connect your Discord account, so the app knows it's you.",
  discordDone: "Your Discord is connected. The apps you write to there know it's you.",
  discordAccount: "Your account here",
  discordId: "Your Discord ID",
  notNow: "Not now",
  discordNoAnswer: "If an app still doesn't answer you there, ask whoever invited you to it.",
  discordOff: "Discord can't be connected right now.",
  discordUnverified:
    "Discord hasn't confirmed the email of that account. Confirm it in Discord (User Settings, My Account), then try again.",
  discordTaken: "That Discord account is already connected to someone else here. Ask whoever invited you to fix it.",
  discordFailed: "Discord didn't finish connecting. Try again.",

  notFoundTitle: "Page not found",
  notFound: "I can't find that page. Check the address, or let me take you to your apps.",
  toApps: "Go to your apps",
  brokenTitle: "Something went wrong",
  broken: "Something went wrong on my side, not yours. Try again in a minute.",
  skip: "Skip to content",
}

export type LoginCopy = typeof en

const es: LoginCopy = {
  title: "Entrar",
  hold: (app) =>
    app
      ? `Un momento, soy el ${BRAND}. Antes de entrar a ${app}, necesito saber quién eres.`
      : `Hola, soy el ${BRAND}. Dime quién eres y te enseño tus apps.`,
  holdInviteOnly: (app) => `A ${app} se entra con invitación. ¿Con qué correo te invitaron?`,
  holdInvited: (app, by) =>
    `${by ? `${by} te invitó` : "Te invitaron"} a ${app}, así que estás en la lista. Solo me falta confirmar que eres tú.`,
  notOnList: (app) =>
    `Ese correo no está en la lista${app ? ` de ${app}` : ""}. Usa el correo donde te invitaron, o pide que inviten este.`,
  firstTime: (google) => `¿Primera vez? Entra con ${google ? "Google o con " : ""}tu correo.`,
  google: "Continuar con Google",
  or: "o",
  email: "Tu correo",
  emailPlaceholder: "ana@ejemplo.com",
  sendCode: "Enviarme un código",
  passkey: "Usar mi huella, rostro o PIN",
  codeSent: (email) => `Te mandé un código a ${email}. ¿Cuál es?`,
  code: "Código de 6 dígitos",
  confirmCode: "Confirmar código",
  enter: (app) => (app ? `Entrar a ${app}` : "Entrar"),
  resend: "Enviar otro código",
  resent: "Va otro código en camino.",
  spam: "¿No llega? Mira en correo no deseado (spam).",
  otherEmail: "Usar otro correo",
  expired: (app) =>
    `La solicitud de ${app ?? "la app"} venció. Entra aquí y luego empieza otra vez desde ${app ?? "la app"}.`,
  failed: "No pudimos entrar a tu cuenta. Prueba otra vez.",
  sendFailed: "No pudimos enviar el código. Prueba otra vez.",
  googleUnconfirmed:
    "Google no puede confirmar que ese correo es tuyo. Esta vez entra con un código y luego conecta Google en tu cuenta.",
  tooSlow: "Pasó mucho tiempo. Prueba otra vez.",
  tooMany: "Demasiados intentos. Espera un minuto y prueba otra vez.",
  wrongCode: "Ese código no es. Revísalo y prueba otra vez.",
  codeExpired: "Ese código venció. Pide otro.",
  codeSpent: "Demasiados intentos con ese código. Pide otro.",
  signingIn: "Un momento.",
  linkFailed: "Con este enlace no pudiste entrar.",
  linkSpent: "El enlace venció o ya se usó.",
  signInAgain: "Prueba otra vez",
  newCode: "Pedir otro código",
  back: (host) => `Vuelves a ${host}`,

  consentTitle: "Entrar",
  consentHeading: (app, name, known, shares) => {
    const who = first(name)
    const hello = known ? `Hola${who ? `, ${who}` : ""}. Ya te conozco.` : `Listo${who ? `, ${who}` : ""}.`
    return `${hello} ${shares ? `${app} va a saber esto de ti.` : `${app} solo va a saber que eres tú.`} ¿Te abro?`
  },
  sameEmail: "La próxima vez usa este mismo correo, aquí y en las otras apps que cuido.",
  shareName: "Tu nombre",
  shareEmail: "Tu correo",
  sharePicture: "Tu foto",
  fromAccount: "La que ves abajo",
  cancel: "Cancelar",
  changeAccount: (name) => (first(name) ? `No soy ${first(name)}` : "No soy yo"),
  connectHeading: (client, app) => `${client} quiere conectarse a ${app}`,
  connectFrom: "Lo pide",
  thisComputer: "una app en esta computadora",
  connectAsYou: (app) => `Podrá usar ${app} como si fueras tú`,
  connectReach: "Ver y cambiar lo mismo que tú puedes ahí.",
  connectReachAway: "Ver y cambiar lo mismo que tú puedes ahí, también cuando no estés.",
  connectAlso: (what) => `También va a saber tu ${what}.`,
  connect: (client) => `Conectar ${client}`,
  what: { name: "nombre", email: "correo", both: "nombre y tu correo" },
  consentExpired: (app) => `Esta solicitud venció. Vuelve a ${app} y empieza otra vez.`,

  nameTitle: "Tu nombre",
  nameHeading: "Gracias, ya sé que eres tú. ¿Cómo te llamas?",
  renameHeading: "¿Qué nombre quieres que vean en tus apps?",
  nameIntro: (app) =>
    `Así vas a aparecer en ${app ? `${app} y en las otras apps` : "las apps"} donde entres con este correo.`,
  nameSave: "Continuar",
  nameSaved: (app) => `Guardamos tu nombre, pero la solicitud venció. Vuelve a ${app ?? "la app"} y entra otra vez.`,
  nameFailed: "No pudimos guardar tu nombre. Prueba otra vez.",

  inviteTitle: "Invitación",
  inviteExpired: "Tu invitación venció. Pídele otra a quien te invitó.",
  inviteInvalid: "Esta invitación ya no funciona. Ya se usó, o tienes una más nueva en tu correo. Si nunca la usaste, pide otra.",

  appsTitle: "Tus apps",
  appsHeading: (name) => `Hola${first(name) ? `, ${first(name)}` : ""}. Estas son tus apps. ¿Cuál te abro?`,
  appsNone: (name, email) =>
    `Hola${first(name) ? `, ${first(name)}` : ""}. Todavía no tienes apps. Abre la dirección de la que quieres, o pídele a quien la maneja que invite a ${email}.`,
  addPasskey: "Activar huella, rostro o PIN",
  passkeyAdded: "Listo. La próxima vez, usa tu huella, rostro o PIN.",
  passkeyFailed: "No pudimos guardarlo. Prueba otra vez.",
  account: "Tu cuenta",
  signOut: "Cerrar sesión",

  accountTitle: "Tu cuenta",
  accountName: "Tu nombre",
  accountNameHint: "El nombre que ven los demás en las apps donde entras.",
  save: "Guardar",
  passkeysTitle: "Huella, rostro o PIN",
  passkeysHint: "Entra sin esperar un código. Tu dispositivo puede llamarlo llave de acceso o passkey.",
  passkeyName: "Nombre de este dispositivo",
  passkeyNamePlaceholder: "Por ejemplo, mi teléfono",
  passkeyUnnamed: "Sin nombre",
  passkeyNew: "Activar",
  passkeyRemove: (name) => `Quitar ${name}`,
  googleHint: "Entra con tu cuenta de Google, sin esperar un código.",
  googleConnected: "Conectado",
  googleConnect: "Conectar Google",
  googleTaken: "Esa cuenta de Google ya es de otra persona aquí. Elige otra.",
  googleUnverified: "Google no ha confirmado el correo de esa cuenta. Confírmalo en Google y prueba otra vez.",
  googleFailed: "Google no terminó de conectar. Prueba otra vez.",

  discordTitle: "Conectar Discord",
  discordAsk: "¿Le escribes a alguna app desde Discord? Conecta tu cuenta de Discord para que la app sepa que eres tú.",
  discordDone: "Tu Discord está conectado. Las apps a las que escribes ahí saben que eres tú.",
  discordAccount: "Tu cuenta aquí",
  discordId: "Tu ID de Discord",
  notNow: "Ahora no",
  discordNoAnswer: "Si una app todavía no te responde ahí, habla con quien te invitó.",
  discordOff: "Ahora mismo no se puede conectar Discord.",
  discordUnverified:
    "Discord no ha confirmado el correo de esa cuenta. Confírmalo en Discord (Ajustes de usuario, Mi cuenta) y prueba otra vez.",
  discordTaken: "Esa cuenta de Discord ya está conectada a otra persona aquí. Pídele a quien te invitó que lo arregle.",
  discordFailed: "Discord no terminó de conectar. Prueba otra vez.",

  notFoundTitle: "Página no encontrada",
  notFound: "No encuentro esa página. Revisa la dirección, o te llevo a tus apps.",
  toApps: "Ir a tus apps",
  brokenTitle: "Algo salió mal",
  broken: "Algo salió mal de mi lado, no del tuyo. Prueba otra vez en un minuto.",
  skip: "Ir al contenido",
}

export const loginCopy: Record<Lang, LoginCopy> = { en, es }

/** Whoever they are, that email has no way in (SIGNUP_NOT_ALLOWED, signup.server.ts). */
export const REFUSED = "signup_not_allowed"

/** Backing out of Google or of the device's prompt: they know, so nothing is said. */
const CANCELLED = new Set(["access_denied", "AUTH_CANCELLED", "ERROR_CEREMONY_ABORTED"])

/**
 * A failed sign-in in words a person can act on, or null when there is nothing
 * to say. An error nobody wrote words for keeps its code next to the fallback,
 * so a screenshot says what happened.
 */
export function signInErrorText(
  t: LoginCopy,
  app: string | null,
  { code, error, status, statusText }: SignInError,
  fallback = t.failed,
): string | null {
  const cause = code ?? error
  if (cause && CANCELLED.has(cause)) return null
  if (status === 429) return t.tooMany
  switch (cause) {
    case REFUSED:
      return t.notOnList(app)
    case "google_email_unconfirmed":
    case "account_not_linked":
      return t.googleUnconfirmed
    case "state_mismatch":
    case "invalid_signature":
      return t.tooSlow
    case "INVALID_OTP":
      return t.wrongCode
    case "OTP_EXPIRED":
      return t.codeExpired
    case "TOO_MANY_ATTEMPTS":
      return t.codeSpent
  }
  const detail = cause ?? [status, statusText].filter(Boolean).join(" ")
  return detail ? `${fallback} (${detail})` : fallback
}
