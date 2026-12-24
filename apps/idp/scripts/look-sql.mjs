import { UpdateApplicationInput } from "@willyim/idp/schemas"

const Look = UpdateApplicationInput.pick({ name: true, logo: true, color: true })

const quote = (s) => `'${s.replaceAll("'", "''")}'`

/**
 * The SQL that changes how `app` looks at its door, or how it looks at `host` when
 * it has another name there (Ink in Bender). Takes what `applications.update` takes,
 * checked by the same schema, and leaves the same audit entry. The first statement
 * returns the client it changed: nothing when there is no such app or host.
 */
export function lookSql({ app, host, ...rest }) {
  const look = Look.parse(rest)
  if (!Object.values(look).some(Boolean)) throw new Error("Nothing to change: give a name, a logo or a color.")

  const isApp = `json_extract(metadata, '$.app') = ${quote(app)}`
  const siteHere = `FROM json_each(metadata, '$.sites') WHERE json_extract(value, '$.host') = ${quote(host ?? "")}`
  const where = host ? `${isApp} AND EXISTS (SELECT 1 ${siteHere})` : isApp

  const inSite = (key) => `(SELECT fullkey ${siteHere}) || '.${key}'`
  const inMetadata = Object.entries(look)
    .filter(([key, value]) => value && (host || key === "color"))
    .map(([key, value]) => `${host ? inSite(key) : `'$.${key}'`}, ${quote(value)}`)
  const set = [
    ...(!host && look.name ? [`name = ${quote(look.name)}`] : []),
    ...(!host && look.logo ? [`icon = ${quote(look.logo)}`] : []),
    ...(inMetadata.length ? [`metadata = json_set(metadata, ${inMetadata.join(", ")})`] : []),
    `updated_at = ${Date.now()}`,
  ]
  const change = quote(JSON.stringify({ ...look, ...(host && { host }) }))
  return [
    `UPDATE oauth_client SET ${set.join(", ")} WHERE ${where} RETURNING client_id;`,
    `INSERT INTO audit_logs (table_name, operation, row_id, new_data, application_id, actor)
     SELECT 'oauth_client', 'update', client_id, ${change}, ${quote(app)}, 'workflow:set-app-look' FROM oauth_client WHERE ${where};`,
  ]
}
