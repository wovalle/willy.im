import { BRAND } from "./brand"
import type { Lang } from "./lang"

/** What a failed sign-in left us to explain: Better Auth's error, or a callback's `?error=`. */
export type SignInError = { code?: string; error?: string; status?: number; statusText?: string }

const en = {
  title: "Sign in",
  heading: (app: string | null) => `Sign in to ${app ?? BRAND}`,
  intro: `Use your ${BRAND} account. If you don't have one, we'll create it when you sign in.`,
  introInviteOnly: (app: string) => `Use your ${BRAND} account. ${app} is invite-only.`,
  google: "Continue with Google",
  or: "or",
  email: "Your email",
  emailPlaceholder: "ana@example.com",
  sendCode: "Email me a code",
  passkey: "Use fingerprint, face or PIN",
  codeHeading: "Check your email",
  codeSent: `El ${BRAND} sent a code to`,
  code: "6-digit code",
  resend: "Send another code",
  resent: "We sent another code.",
  otherEmail: "Use a different email",
  expired: (app: string | null) =>
    `Your sign-in request from ${app ?? "the app"} expired. Sign in here, then start again from ${app ?? "the app"}.`,
  failed: "We couldn't sign you in. Try again.",
  sendFailed: "We couldn't send the code. Try again.",
  inviteOnly: (app: string | null) =>
    `${app ?? "This app"} is invite-only, and that email isn't invited. Use the one you were invited with.`,
  googleUnconfirmed:
    "Google can't confirm that email is yours. Get a code by email this time, then connect Google in your account.",
  tooSlow: "That took too long. Try again.",
  tooMany: "Too many tries. Wait a minute and try again.",
  wrongCode: "That code isn't right. Check it and try again.",
  codeExpired: "That code expired. Ask for another one.",
  codeSpent: "Too many tries with that code. Ask for another one.",
  signingIn: "Signing you in",
  linkFailed: "This link didn't sign you in",
  linkSpent: "The link expired or was already used.",
  signInAgain: "Sign in again",
  back: (host: string) => `You'll go back to ${host}`,

  consentTitle: "Authorize",
  consentHeading: (app: string) => `Sign in to ${app}?`,
  consentIntro: (app: string) => `${app} will know this about you:`,
  consentOnlyYou: (app: string) => `${app} will only know it's you.`,
  shareName: "Your name",
  shareEmail: "Your email",
  sharePicture: "Your picture",
  fromAccount: "From your account",
  allow: "Continue",
  cancel: "Cancel",
  changeAccount: "Change",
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
  nameHeading: "What's your name?",
  nameIntro: (app: string | null) => `${app ? `${app} and the other apps` : "The apps"} where you use your ${BRAND} account will show it.`,
  nameSaved: (app: string | null) =>
    `Your name is saved, but your sign-in request expired. Go back to ${app ?? "the app"} and sign in again.`,
  nameFailed: "We couldn't save your name. Try again.",

  inviteTitle: "Invitation",
  inviteHeading: (app: string) => `You're invited to ${app}`,
  inviteIntro: (email: string) => `Sign in with ${email} to accept.`,
  inviteOther: (email: string) => `You're signed in as ${email}, which isn't the invited email.`,
  inviteAccept: "Accept and sign in",
  inviteExpired: "Your invitation expired",
  inviteExpiredText: "Ask whoever invited you to send another one.",
  inviteInvalid: "This invitation doesn't work",
  inviteInvalidText: "It was already used, or a newer one replaced it. If you accepted it before, just sign in.",
  signIn: "Sign in",
}

export type LoginCopy = typeof en

const es: LoginCopy = {
  title: "Entrar",
  heading: (app) => (app ? `Entra a ${app}` : `Entra con ${BRAND}`),
  intro: `Usa tu cuenta ${BRAND}. Si no tienes, la creamos al entrar.`,
  introInviteOnly: (app) => `Usa tu cuenta ${BRAND}. A ${app} se entra con invitación.`,
  google: "Continuar con Google",
  or: "o",
  email: "Tu correo",
  emailPlaceholder: "ana@ejemplo.com",
  sendCode: "Enviarme un código",
  passkey: "Entrar con huella, rostro o PIN",
  codeHeading: "Revisa tu correo",
  codeSent: `El ${BRAND} te mandó un código a`,
  code: "Código de 6 dígitos",
  resend: "Enviar otro código",
  resent: "Te mandamos otro código.",
  otherEmail: "Usar otro correo",
  expired: (app) =>
    `La solicitud de ${app ?? "la app"} venció. Entra aquí y luego empieza otra vez desde ${app ?? "la app"}.`,
  failed: "No pudimos entrar a tu cuenta. Prueba otra vez.",
  sendFailed: "No pudimos enviar el código. Prueba otra vez.",
  inviteOnly: (app) =>
    `A ${app ?? "esta app"} se entra con invitación y ese correo no la tiene. Usa el correo donde te invitaron.`,
  googleUnconfirmed:
    "Google no puede confirmar que ese correo es tuyo. Esta vez entra con un código y luego conecta Google en tu cuenta.",
  tooSlow: "Pasó mucho tiempo. Prueba otra vez.",
  tooMany: "Demasiados intentos. Espera un minuto y prueba otra vez.",
  wrongCode: "Ese código no es. Revísalo y prueba otra vez.",
  codeExpired: "Ese código venció. Pide otro.",
  codeSpent: "Demasiados intentos con ese código. Pide otro.",
  signingIn: "Entrando",
  linkFailed: "Este enlace no funcionó",
  linkSpent: "El enlace venció o ya se usó.",
  signInAgain: "Entrar otra vez",
  back: (host) => `Vuelves a ${host}`,

  consentTitle: "Autorizar",
  consentHeading: (app) => `¿Quieres entrar a ${app}?`,
  consentIntro: (app) => `${app} va a saber esto de ti:`,
  consentOnlyYou: (app) => `${app} solo va a saber que eres tú.`,
  shareName: "Tu nombre",
  shareEmail: "Tu correo",
  sharePicture: "Tu foto",
  fromAccount: "La de tu cuenta",
  allow: "Continuar",
  cancel: "Cancelar",
  changeAccount: "Cambiar",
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
  nameHeading: "¿Cómo te llamas?",
  nameIntro: (app) => `Lo van a mostrar ${app ? `${app} y las demás apps` : "las apps"} donde uses tu cuenta ${BRAND}.`,
  nameSaved: (app) => `Guardamos tu nombre, pero la solicitud venció. Vuelve a ${app ?? "la app"} y entra otra vez.`,
  nameFailed: "No pudimos guardar tu nombre. Prueba otra vez.",

  inviteTitle: "Invitación",
  inviteHeading: (app) => `Te invitaron a ${app}`,
  inviteIntro: (email) => `Entra con ${email} para aceptar.`,
  inviteOther: (email) => `Ahora estás con la cuenta de ${email}, que no es el correo invitado.`,
  inviteAccept: "Aceptar y entrar",
  inviteExpired: "Tu invitación venció",
  inviteExpiredText: "Pídele otra a quien te invitó.",
  inviteInvalid: "Esta invitación no funciona",
  inviteInvalidText: "Ya se usó, o hay una más nueva. Si ya la habías aceptado, solo entra.",
  signIn: "Entrar",
}

export const loginCopy: Record<Lang, LoginCopy> = { en, es }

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
    case "signup_not_allowed":
      return t.inviteOnly(app)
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
