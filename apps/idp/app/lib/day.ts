import type { Lang } from "./lang"

/** A date, the same way for whoever reads it: 30 Dec 2026. The console is in English. */
export const day = (date: Date | string, lang: Lang = "en") =>
  new Date(date).toLocaleDateString(lang === "es" ? "es-DO" : "en-GB", { day: "numeric", month: "short", year: "numeric" })
