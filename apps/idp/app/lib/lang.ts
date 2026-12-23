/** The languages the sign-in pages and emails speak. The console is in English. */
export type Lang = "en" | "es"

const isLang = (value: unknown): value is Lang => value === "en" || value === "es"

/** The person's own pick (a cookie), else the first one their browser asks for, else English. */
export function langOf(request: Pick<Request, "headers">): Lang {
  const picked = /(?:^|;\s*)lang=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1]
  if (isLang(picked)) return picked
  const asked = (request.headers.get("accept-language") ?? "")
    .split(",")
    .map((tag) => tag.trim().split(/[-;]/)[0].toLowerCase())
  return asked.find(isLang) ?? "en"
}

/** Remembers a language picked on the page; null when `value` isn't one. */
export function langCookie(value: unknown): string | null {
  if (!isLang(value)) return null
  return `lang=${value}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly`
}
