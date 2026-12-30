/**
 * What people call this identity provider. It serves apps on many domains, so
 * the name says nothing about any of them.
 *
 * To the people of the apps, Guachi is the guard at the door (guachimán): they
 * enter the app, and he checks them first. He speaks in the first person on the
 * sign-in pages, and never asks anyone to sign in with him or
 * to have an account of his. He signs as "Guachi", in Spanish "El Guachi".
 *
 * The emails and the pages of an invitation are the app's own, without him
 * (emails.ts, `own` in components/doorway.tsx).
 *
 * Who he is, how he talks and how he looks: docs/guachi.md.
 *
 * In the console, which only admins see, `Guachi` is the product.
 *
 * The address (idp.willy.im), the claim names and the packages are identifiers,
 * not the name, and keep theirs.
 */
export const BRAND = "Guachi"

/** A page's title in the browser. `app`: the page is that app's own. */
export const pageTitle = (title: string, app?: string | null) => [{ title: `${title} · ${app ?? BRAND}` }]
