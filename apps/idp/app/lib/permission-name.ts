/**
 * An app declares its permissions as keys for its code (`invoices:write`). These
 * read them out for a person: what comes last is usually what it lets them do.
 */

const VERBS: Record<string, string> = {
  read: "See",
  view: "See",
  list: "See",
  write: "Change",
  update: "Change",
  edit: "Change",
  create: "Add",
  add: "Add",
  delete: "Delete",
  remove: "Remove",
  manage: "Manage",
  send: "Send",
  approve: "Approve",
  invite: "Invite",
  import: "Import",
  export: "Export",
  "*": "Everything in",
}

const words = (part: string) => part.replace(/[-_.]+/g, " ").trim()
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** `invoices:write` is "Change invoices"; one with no verb we know keeps its own words, "Tool: remember". */
export function permissionName(key: string): string {
  const parts = key.split(":").filter(Boolean)
  const action = parts.at(-1) ?? key
  const thing = parts.slice(0, -1).map(words).join(" ")
  if (!thing) return capital(words(action))
  const verb = VERBS[action]
  return verb ? `${verb} ${thing}` : `${capital(thing)}: ${words(action)}`
}

/**
 * By what they are about, in the order they were declared; whatever stands alone
 * goes last, together. One group with no name when there is nothing to sort.
 */
export function permissionGroups<K extends string>(keys: readonly K[]): { name: string; keys: K[] }[] {
  const about = (key: string) => (key.includes(":") ? key.slice(0, key.indexOf(":")) : "")
  const groups = new Map<string, K[]>()
  for (const key of keys) groups.set(about(key), [...(groups.get(about(key)) ?? []), key])
  const named = [...groups].filter(([name, group]) => name && group.length > 1)
  const rest = keys.filter((key) => !named.some(([name]) => name === about(key)))
  if (named.length + (rest.length ? 1 : 0) < 2) return [{ name: "", keys: [...keys] }]
  return [
    ...named.map(([name, group]) => ({ name: capital(words(name)), keys: group })),
    ...(rest.length ? [{ name: "Other", keys: rest }] : []),
  ]
}
