-- The first Google sign-in opened a second account for someone who already had
-- one under another email. Both are theirs, and they asked for it: Google opens
-- their first account from now on, and the second one goes.
--
-- Only if the second is what it looks like: made by that sign-in, with no other
-- way in, and holding nothing. Otherwise neither statement touches a row. What
-- goes with it is its sessions, consents and tokens.
UPDATE `account`
SET `user_id` = (SELECT `id` FROM `user` WHERE `id` GLOB 'hlw5y8TSYU*' AND `role` = 'admin'),
    `updated_at` = unixepoch() * 1000
WHERE `provider_id` = 'google'
  AND `user_id` = (
    SELECT `id` FROM `user`
    WHERE `id` GLOB 'yH44xiYd5o*' AND `role` IS NOT 'admin'
      AND `created_at` BETWEEN 1798130481000 AND 1798130515000
  )
  AND (SELECT count(*) FROM `account` a WHERE a.`user_id` = `account`.`user_id`) = 1
  AND (SELECT count(*) FROM `user` WHERE `id` GLOB 'hlw5y8TSYU*' AND `role` = 'admin') = 1
  AND NOT EXISTS (SELECT 1 FROM `account` a WHERE a.`user_id` GLOB 'hlw5y8TSYU*' AND a.`provider_id` = 'google')
  AND NOT EXISTS (SELECT 1 FROM `application_member` x WHERE x.`user_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `application_invitation` x WHERE x.`invited_by_user_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `member` x WHERE x.`user_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `invitation` x WHERE x.`inviter_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `passkey` x WHERE x.`user_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `oauth_client` x WHERE x.`user_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `api_key` x WHERE x.`created_by_user_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `app_token` x WHERE x.`issued_by_user_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `user_api_key` x WHERE x.`user_id` = `account`.`user_id`)
  AND NOT EXISTS (SELECT 1 FROM `linked_identity` x WHERE x.`user_id` = `account`.`user_id`);
--> statement-breakpoint
DELETE FROM `user`
WHERE `id` GLOB 'yH44xiYd5o*' AND `role` IS NOT 'admin'
  AND `created_at` BETWEEN 1798130481000 AND 1798130515000
  AND NOT EXISTS (SELECT 1 FROM `account` a WHERE a.`user_id` = `user`.`id`)
  AND EXISTS (SELECT 1 FROM `account` a WHERE a.`user_id` GLOB 'hlw5y8TSYU*' AND a.`provider_id` = 'google');
