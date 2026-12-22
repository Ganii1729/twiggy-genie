ALTER TABLE `users` ADD `share` text;--> statement-breakpoint
ALTER TABLE `users` ADD `shareUntil` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `users_share_unique` ON `users` (`share`);