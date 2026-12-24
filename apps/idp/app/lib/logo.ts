/**
 * An app's logo as the `src` of an image, the only way it is ever drawn: there an
 * SVG runs no scripts and loads nothing else.
 */
export const logoSrc = (logo: string | null) => (logo ? `data:image/svg+xml,${encodeURIComponent(logo)}` : null)
