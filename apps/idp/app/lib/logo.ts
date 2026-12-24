/**
 * An app's logo as the `src` of an image, the only way it is ever drawn: there an
 * SVG runs no scripts and loads nothing else. Bender's is still the address of its
 * file in public/icons.
 */
export const logoSrc = (logo: string | null) => {
  if (!logo) return null
  return logo.startsWith("https://") ? logo : `data:image/svg+xml,${encodeURIComponent(logo)}`
}
