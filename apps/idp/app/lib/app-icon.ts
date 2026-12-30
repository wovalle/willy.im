import type { Look } from "./consent.server"

/**
 * An app's icon as a picture any mail app draws: Gmail and Outlook drop SVG, so
 * `GET /icon/:clientId/logo.png` (routes/icon.ts) turns the registered logo into a PNG.
 */

/** The color of an app that chose none. */
export const PLAIN_DOOR = "#2c3c72"

/** An app's icon as the SVG of a tile: its logo on its color, as components/mosaic.tsx shows it. */
export const iconTile = ({ logo, color }: { logo: string; color: string }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100"><rect width="100" height="100" fill="${color}"/><image x="22" y="22" width="56" height="56" xlink:href="data:image/svg+xml;base64,${toBase64(logo)}"/></svg>`

function toBase64(text: string): string {
  let bytes = ""
  for (const byte of new TextEncoder().encode(text)) bytes += String.fromCharCode(byte)
  return btoa(bytes)
}

/** Where that picture is. `v` changes with the look, because mail apps keep a copy for good. */
export function iconPath(clientId: string, look: Pick<Look, "logo" | "color">, host: string | null = null): string | null {
  if (!look.logo) return null
  let hash = 0x811c9dc5
  for (const char of `${look.color}${look.logo}`) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193)
  const query = new URLSearchParams({ ...(host && { host }), v: (hash >>> 0).toString(36) })
  return `/icon/${encodeURIComponent(clientId)}/logo.png?${query}`
}
