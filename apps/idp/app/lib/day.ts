/** A date in the console, the same way for whoever reads it: 30 Dec 2026. */
export const day = (date: Date | string) =>
  new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
