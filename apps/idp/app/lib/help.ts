/** Where an app gives help (an email address or an https page, HELP_RE in @willyim/idp), as the address of a button. */
export const helpHref = (help: string) => (/^https:/i.test(help) ? help : `mailto:${help}`)
