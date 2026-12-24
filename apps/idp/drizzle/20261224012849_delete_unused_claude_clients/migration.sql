-- Old Claude clients that the migration before this one left: it kept any with a
-- secret or with metadata that mentions an app, to be sure that it touched no
-- application. These are known by what they are, Claude's name with Claude's
-- redirect. As there, only what holds no token that still works. An hour is long
-- past the ten minutes that a sign-in has to finish.
DELETE FROM `oauth_client`
WHERE `client_discovery_id` IS NULL
  AND `name` = 'Claude'
  AND `redirect_uris` LIKE '%https://claude.ai/api/mcp/auth_callback%'
  AND json_extract(`metadata`, '$.app') IS NULL
  AND `created_at` < (unixepoch() - 3600) * 1000
  AND NOT EXISTS (
    SELECT 1 FROM `oauth_refresh_token` t
    WHERE t.`client_id` = `oauth_client`.`client_id`
      AND t.`revoked` IS NULL AND t.`expires_at` > unixepoch() * 1000
  )
  AND NOT EXISTS (
    SELECT 1 FROM `oauth_access_token` t
    WHERE t.`client_id` = `oauth_client`.`client_id`
      AND t.`revoked` IS NULL AND t.`expires_at` > unixepoch() * 1000
  );
