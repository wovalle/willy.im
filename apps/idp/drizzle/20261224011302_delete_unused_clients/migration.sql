-- The clients that Claude and others registered, one per connection, before they
-- said who they are with a URL. Only what nobody uses: public clients that are no
-- application, older than a day, with no token that still works. Deleting one
-- takes its spent tokens and its consents along; nobody has to sign in again.
-- Something other than Claude that people agreed to and that never held a refresh
-- token may work without one, so it stays.
DELETE FROM `oauth_client`
WHERE `client_discovery_id` IS NULL
  AND `client_secret` IS NULL
  AND coalesce(`metadata`, '') NOT LIKE '%app%'
  AND `created_at` < (unixepoch() - 86400) * 1000
  AND NOT EXISTS (
    SELECT 1 FROM `oauth_refresh_token` t
    WHERE t.`client_id` = `oauth_client`.`client_id`
      AND t.`revoked` IS NULL AND t.`expires_at` > unixepoch() * 1000
  )
  AND NOT EXISTS (
    SELECT 1 FROM `oauth_access_token` t
    WHERE t.`client_id` = `oauth_client`.`client_id`
      AND t.`revoked` IS NULL AND t.`expires_at` > unixepoch() * 1000
  )
  AND (
    `name` LIKE 'Claude%'
    OR NOT EXISTS (SELECT 1 FROM `oauth_consent` c WHERE c.`client_id` = `oauth_client`.`client_id`)
    OR EXISTS (SELECT 1 FROM `oauth_refresh_token` t WHERE t.`client_id` = `oauth_client`.`client_id`)
  );
