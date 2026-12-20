ALTER TABLE `audit_logs` ADD `actor_id` text;--> statement-breakpoint
ALTER TABLE `user_api_key` ADD `delegate` integer DEFAULT false NOT NULL;