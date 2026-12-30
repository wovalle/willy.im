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
  /** An app that takes only the people it invited. It doesn't say so. */
  holdListed: (app: string) => `Hi, I'm ${BRAND}. To get into ${app}, I need to confirm who you are.`,
  /** The app speaks, as in the invitation's email. */
  holdInvited: (app: string, by: string | null) =>
    `${by ? `${by} sent you` : "You got"} an invitation to ${app}. ${app} wants to know who you are.`,
  // Never why: whether an email has an account, or an app takes only invited people, is nobody's business.
  notFoundUser: (app: string | null) => `I can't find your user${app ? ` in ${app}` : ""}.`,
  notFoundUserHint: "Try another email, or get help.",
  help: (app: string) => `Get help from ${app}`,
  helpAsk: (app: string | null) => `Still can't get in? Ask whoever told you about ${app ?? "the app"}.`,
  firstTime: (google: boolean) => `First time? Use ${google ? "Google or " : ""}your email. You can set up your fingerprint later.`,
  google: "Continue with Google",
  or: "or",
  email: "Your email",
  emailPlaceholder: "ana@example.com",
  sendCode: "Email me a code",
  passkey: "Use my fingerprint, face or PIN",
  codeSent: (email: string) => `I sent a code to ${email}. Type it here to enter.`,
  code: "6-digit code",
  codeHint: "It's the 6 numbers in the email I just sent you. It expires in 10 minutes.",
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
  linkFailed: "There's a problem with this link.",
  linkSpent: "It expired, or it was already used. Get a new code to enter.",
  signInAgain: "Try again",
  newCode: "Get a new code",
  back: (host: string) => `You'll go back to ${host}`,

  consentTitle: "Enter",
  consentHeading: (app: string, name: string | null, shares: boolean) =>
    `Hi${first(name) ? `, ${first(name)}` : ""}. To register you in ${app}, ${shares ? "I need to share this about you." : "I'll only confirm that it's you."}`,
  consentOnce: "I only ask the first time. After that, always enter with this email.",
  cancelled: (app: string) => `Okay, I didn't share anything with ${app}.`,
  cancelledHint: (app: string) => `You're not registered in ${app}. You can do it whenever you want.`,
  register: (app: string) => `Register in ${app}`,
  shareName: "Your name",
  shareEmail: "Your email",
  sharePicture: "Your picture",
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
  nameHeading: "Hi, thanks for signing up. What's your name?",
  renameHeading: "What name should people see in your apps?",
  nameIntro: (app: string | null) =>
    `This is how you'll appear in ${app ? `${app} and in all your apps` : "all your apps"}.`,
  nameSave: "Continue",
  nameSaved: (app: string | null) =>
    `Your name is saved, but your sign-in request expired. Go back to ${app ?? "the app"} and sign in again.`,
  nameFailed: "We couldn't save your name. Try again.",

  inviteTitle: "Invitation",
  inviteInvalid: "Unfortunately, this invitation doesn't look valid.",
  inviteUsed: "If you used it before, enter with your email. If not, ask whoever sent it for a new one.",
  inviteAsk: (by: string | null) =>
    `It expired. I can ask ${by ?? "whoever sent it"} for a new one, and it will go to the same email as this one.`,
  inviteEnter: "Enter with my email",
  inviteAskButton: "Ask for a new one",
  inviteAsked: (by: string | null) => `Done. I asked ${by ?? "whoever invited you"} for a new invitation.`,
  inviteAskedHint: "When they accept, it will go to the same email as before. You can close this page.",
  inviteAskFailed: "I couldn't ask for it. Try again in a minute.",

  renewTitle: "New invitation",
  renewHeading: (email: string, app: string) => `${email} needs a new invitation to ${app}. Shall I send it?`,
  renewHint: "The one they had expired. The new one expires in 7 days, and gives them the same permissions.",
  renewButton: "Send a new invitation",
  renewDone: (email: string) => `Done. I sent a new invitation to ${email}.`,
  renewGone: "This invitation isn't waiting anymore.",
  renewGoneHint: "They already got in, or someone removed it. You can invite them again from the app's members.",

  appsTitle: "Your apps",
  appsHeading: (name: string | null) => `Hi${first(name) ? `, ${first(name)}` : ""}. These are your apps.`,
  appsNone: (name: string | null) => `Hi${first(name) ? `, ${first(name)}` : ""}. You don't have any apps yet.`,
  appsNoneHint: "Open the address of the app you want. If it doesn't let you in, ask whoever runs it to invite you with this email:",
  passkeyTip: "Enter faster next time",
  passkeyTipHint:
    "Use the fingerprint, face or PIN you unlock this device with, and skip the email code. None of it ever leaves your device.",
  addPasskey: "Set it up",
  passkeyAdded: "Done. Next time, use your fingerprint, face or PIN.",
  passkeyFailed: "We couldn't save it. Try again.",
  account: "Your account",
  signOut: "Sign out",

  accountTitle: "Your account",
  accountName: "Your name",
  save: "Save",
  passkeysTitle: "Fingerprint, face or PIN",
  passkeysHint:
    "Enter with what you unlock your device with, instead of waiting for a code. None of it ever leaves your device. It's also called a passkey.",
  passkeyUnnamed: "A device",
  passkeyNew: "Set it up on this device",
  passkeySince: (day: string) => `Since ${day}`,
  passkeyRemove: (name: string) => `Remove ${name}`,
  googleHint: "Enter with your Google account, without waiting for a code.",
  googleConnected: "Connected",
  googleConnect: "Connect Google",
  googleTaken: "That Google account belongs to someone else here. Pick another one.",
  googleUnverified: "Google hasn't confirmed the email of that account. Confirm it with Google, then try again.",
  googleFailed: "Google didn't finish connecting. Try again.",

  discordTitle: "Connect Discord",
  discordAsk: "Connect your Discord account.",
  discordWhy: "When you write to one of your apps on Discord, it will know it's you.",
  discordDone: "Your Discord is connected.",
  discordAccount: "Your email in Guachi",
  discordId: "Your Discord ID",
  notNow: "Not now",
  discordNoAnswer: "If an app still doesn't answer you there, ask whoever invited you to it.",
  discordOff: "Discord can't be connected right now.",
  discordUnverified:
    "Discord hasn't confirmed the email of that account. Confirm it in Discord (User Settings, My Account), then try again.",
  discordTaken: "That Discord account is already connected to someone else here. Ask whoever invited you to fix it.",
  discordFailed: "Discord didn't finish connecting. Try again.",

  notFoundTitle: "404, not found",
  notFound: "404, not found.",
  notFoundHint: "This page doesn't exist, or its address changed.",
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
  holdListed: (app) => `Hola, soy el ${BRAND}. Para poder acceder a ${app}, necesito confirmar quién eres.`,
  holdInvited: (app, by) =>
    `${by ? `${by} te envió` : "Te enviaron"} una invitación a ${app}. ${app} quiere saber quién eres.`,
  notFoundUser: (app) => `No encuentro tu usuario${app ? ` en ${app}` : ""}.`,
  notFoundUserHint: "Prueba con otro correo, o pide ayuda.",
  help: (app) => `Pedir ayuda a ${app}`,
  helpAsk: (app) => `¿Sigues sin poder entrar? Pregúntale a quien te habló de ${app ?? "la app"}.`,
  firstTime: (google) => `¿Primera vez? Entra con ${google ? "Google o con " : ""}tu correo. La huella se activa después.`,
  google: "Continuar con Google",
  or: "o",
  email: "Tu correo",
  emailPlaceholder: "ana@ejemplo.com",
  sendCode: "Enviarme un código",
  passkey: "Usar mi huella, rostro o PIN",
  codeSent: (email) => `Te mandé un código a ${email}. Escríbelo aquí para entrar.`,
  code: "Código de 6 dígitos",
  codeHint: "Son los 6 números del correo que te acabo de enviar. Vence en 10 minutos.",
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
  linkFailed: "Hay un problema con este enlace.",
  linkSpent: "Venció o ya se usó. Pide otro código para entrar.",
  signInAgain: "Prueba otra vez",
  newCode: "Pedir otro código",
  back: (host) => `Vuelves a ${host}`,

  consentTitle: "Entrar",
  consentHeading: (app, name, shares) =>
    `Hola${first(name) ? `, ${first(name)}` : ""}. Para registrarte en ${app}, ${shares ? "necesito compartir esta información tuya." : "solo voy a confirmar que eres tú."}`,
  consentOnce: "Solo te lo pido la primera vez. Después, entra siempre con este correo.",
  cancelled: (app) => `Está bien, no compartí nada con ${app}.`,
  cancelledHint: (app) => `No te registraste en ${app}. Puedes hacerlo cuando quieras.`,
  register: (app) => `Registrarme en ${app}`,
  shareName: "Tu nombre",
  shareEmail: "Tu correo",
  sharePicture: "Tu foto",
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
  nameHeading: "Hola, gracias por registrarte. ¿Me dejas saber tu nombre?",
  renameHeading: "¿Qué nombre quieres que vean en tus apps?",
  nameIntro: (app) =>
    `Así vas a aparecer en ${app ? `${app} y en todas tus apps` : "todas tus apps"}.`,
  nameSave: "Continuar",
  nameSaved: (app) => `Guardamos tu nombre, pero la solicitud venció. Vuelve a ${app ?? "la app"} y entra otra vez.`,
  nameFailed: "No pudimos guardar tu nombre. Prueba otra vez.",

  inviteTitle: "Invitación",
  inviteInvalid: "Lamentablemente, esta invitación parece inválida.",
  inviteUsed: "Si ya la usaste, entra con tu correo. Si no, pídele una nueva a quien te la envió.",
  inviteAsk: (by) => `Venció. Puedo pedirle una nueva a ${by ?? "quien te la envió"}, y te llega al mismo correo que esta.`,
  inviteEnter: "Entrar con mi correo",
  inviteAskButton: "Pedir una nueva",
  inviteAsked: (by) => `Listo, le pedí una invitación nueva a ${by ?? "quien te invitó"}.`,
  inviteAskedHint: "Cuando la acepte, te llega al mismo correo de antes. Ya puedes cerrar esta página.",
  inviteAskFailed: "No pude pedirla. Prueba otra vez en un minuto.",

  renewTitle: "Invitación nueva",
  renewHeading: (email, app) => `${email} necesita una invitación nueva a ${app}. ¿Se la envío?`,
  renewHint: "La que tenía venció. La nueva vence en 7 días, y le da los mismos permisos.",
  renewButton: "Enviar invitación nueva",
  renewDone: (email) => `Listo, le envié una invitación nueva a ${email}.`,
  renewGone: "Esta invitación ya no está pendiente.",
  renewGoneHint: "Ya entró, o alguien la quitó. Puedes invitarle otra vez desde los miembros de la app.",

  appsTitle: "Tus apps",
  appsHeading: (name) => `Hola${first(name) ? `, ${first(name)}` : ""}. Estas son tus apps.`,
  appsNone: (name) => `Hola${first(name) ? `, ${first(name)}` : ""}. Todavía no tienes apps.`,
  appsNoneHint: "Abre la dirección de la app que quieres. Si no te deja entrar, pídele a quien la maneja que te invite con este correo:",
  passkeyTip: "Entra más rápido la próxima vez",
  passkeyTipHint:
    "Usa la huella, el rostro o el PIN con que desbloqueas este dispositivo, sin esperar un código. Eso nunca sale de tu dispositivo.",
  addPasskey: "Activar",
  passkeyAdded: "Listo. La próxima vez, usa tu huella, rostro o PIN.",
  passkeyFailed: "No pudimos guardarlo. Prueba otra vez.",
  account: "Tu cuenta",
  signOut: "Cerrar sesión",

  accountTitle: "Tu cuenta",
  accountName: "Tu nombre",
  save: "Guardar",
  passkeysTitle: "Huella, rostro o PIN",
  passkeysHint:
    "Entra con lo que usas para desbloquear tu dispositivo, sin esperar un código. Eso nunca sale de tu dispositivo. También se llama llave de acceso o passkey.",
  passkeyUnnamed: "Un dispositivo",
  passkeyNew: "Activar en este dispositivo",
  passkeySince: (day) => `Desde el ${day}`,
  passkeyRemove: (name) => `Quitar ${name}`,
  googleHint: "Entra con tu cuenta de Google, sin esperar un código.",
  googleConnected: "Conectado",
  googleConnect: "Conectar Google",
  googleTaken: "Esa cuenta de Google ya es de otra persona aquí. Elige otra.",
  googleUnverified: "Google no ha confirmado el correo de esa cuenta. Confírmalo en Google y prueba otra vez.",
  googleFailed: "Google no terminó de conectar. Prueba otra vez.",

  discordTitle: "Conectar Discord",
  discordAsk: "Conecta tu cuenta de Discord.",
  discordWhy: "Así, cuando le escribas a una de tus apps por Discord, va a saber que eres tú.",
  discordDone: "Tu Discord está conectado.",
  discordAccount: "Tu correo en Guachi",
  discordId: "Tu ID de Discord",
  notNow: "Ahora no",
  discordNoAnswer: "Si una app todavía no te responde ahí, habla con quien te invitó.",
  discordOff: "Ahora mismo no se puede conectar Discord.",
  discordUnverified:
    "Discord no ha confirmado el correo de esa cuenta. Confírmalo en Discord (Ajustes de usuario, Mi cuenta) y prueba otra vez.",
  discordTaken: "Esa cuenta de Discord ya está conectada a otra persona aquí. Pídele a quien te invitó que lo arregle.",
  discordFailed: "Discord no terminó de conectar. Prueba otra vez.",

  notFoundTitle: "404, no encontrado",
  notFound: "404, no encontrado.",
  notFoundHint: "Esta página no existe, o cambió de dirección.",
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
      return t.notFoundUser(app)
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
