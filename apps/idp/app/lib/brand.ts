/**
 * What people call this identity provider. It serves apps on many domains, so
 * the name says nothing about any of them.
 *
 * Two ways to say it, and they mean different things:
 *
 * - `Guachi`, no article, is the product and the account: "Sign in with Guachi",
 *   "your Guachi account".
 * - `El Guachi` is the watchman (guachimán), when he does something: "El Guachi
 *   sent a code to…", "El Guachi will tell it who you are". The sentence around
 *   him stays in English. Only for what the IdP really does, at most once per
 *   screen.
 *
 * The address (idp.willy.im), the claim names and the packages are identifiers,
 * not the name, and keep theirs.
 */
export const BRAND = "Guachi"

export const pageTitle = (title: string) => [{ title: `${title} · ${BRAND}` }]
