// What the sign-in server answers, in the student's words, and what its emails bring.

type T = (es: string, en: string) => string;

/** What the library throws or returns, as far as it matters here. */
export interface AuthTrouble {
  name?: string;
  code?: string;
  status?: number;
  message?: string;
}

/** Codes from Supabase's list. Anything else is said as it comes. */
const SAID: Record<string, [string, string]> = {
  invalid_credentials: ["El correo o la contraseña no coinciden.", "That email and password don't match."],
  email_not_confirmed: ["Falta confirmar tu correo.", "Your email isn't confirmed yet."],
  provider_disabled: ["Entrar con Google no está activado en este tablero.", "This board doesn't have signing in with Google turned on."],
  bad_oauth_state: ["Google tardó demasiado en responder. Prueba otra vez.", "Google took too long to answer. Try again."],
  bad_oauth_callback: ["Google no terminó de responder. Prueba otra vez.", "Google didn't finish answering. Try again."],
  flow_state_expired: ["Pasó demasiado tiempo. Prueba otra vez.", "It took too long. Try again."],
  flow_state_not_found: ["Pasó demasiado tiempo. Prueba otra vez.", "It took too long. Try again."],
  signup_disabled: ["Este tablero no acepta cuentas nuevas.", "This board doesn't take new accounts."],
  email_provider_disabled: ["Este tablero no acepta cuentas con correo.", "This board doesn't take accounts with an email."],
  user_already_exists: ["Ya hay una cuenta con ese correo.", "There is already an account with that email."],
  email_exists: ["Ya hay una cuenta con ese correo.", "There is already an account with that email."],
  user_banned: ["Esta cuenta está bloqueada.", "This account is blocked."],
  over_request_rate_limit: ["Demasiados intentos. Espera un minuto y prueba otra vez.", "Too many tries. Wait a minute and try again."],
  over_email_send_rate_limit: ["Ya se envió un correo hace poco. Espera unos minutos antes de pedir otro.", "An email was sent a moment ago. Wait a few minutes before asking for another."],
  email_address_not_authorized: ["El tablero todavía no puede enviar correos a esa dirección.", "The board can't send emails to that address yet."],
  email_address_invalid: ["Ese correo no parece válido.", "That email doesn't look right."],
  validation_failed: ["Revisa el correo: algo no está bien escrito.", "Check the email: something isn't written right."],
  otp_expired: ["El código venció o no es ese. Pide otro.", "That code expired or isn't the right one. Ask for another."],
  same_password: ["Esa ya era tu contraseña. Escribe una distinta.", "That was already your password. Write a different one."],
};

/** Nobody answered: no internet, or the server is down. */
export const isUnreachable = (e: AuthTrouble) => e.name === "AuthRetryableFetchError" || /failed to fetch|load failed|networkerror/i.test(e.message ?? "");

export function authText(e: AuthTrouble, t: T): string {
  if (isUnreachable(e)) return t("No hay conexión con el tablero. Revisa tu internet y prueba otra vez.", "The board can't be reached. Check your internet and try again.");
  if (e.code === "weak_password") {
    const least = e.message?.match(/at least (\d+)/)?.[1];
    return least
      ? t(`La contraseña necesita al menos ${least} caracteres.`, `The password needs at least ${least} characters.`)
      : t("Esa contraseña es fácil de adivinar. Hazla más larga, con letras, números y símbolos.", "That password is easy to guess. Make it longer, with letters, numbers and symbols.");
  }
  const said = SAID[e.code ?? ""];
  if (said) return t(...said);
  return `${t("No se pudo", "It didn't work")}: ${e.message || t("el servidor no dijo por qué", "the server didn't say why")}`;
}

/** What to paste from the email: its code, or the whole link when that is all it brings. */
export function readCode(text: string): { token: string } | { token_hash: string } | null {
  const clean = text.trim();
  const digits = clean.replace(/[\s-]/g, "");
  if (/^\d{6,10}$/.test(digits)) return { token: digits };
  try {
    const { searchParams } = new URL(clean);
    const hash = searchParams.get("token_hash") ?? searchParams.get("token");
    return hash ? { token_hash: hash } : null;
  } catch {
    return null;
  }
}

/** Not a rule for emails, only enough to catch a slip before asking the server. */
export const looksLikeEmail = (text: string) => /^\S+@\S+\.\S+$/.test(text.trim());
