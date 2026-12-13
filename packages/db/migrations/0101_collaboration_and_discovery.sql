CREATE TABLE `gallery_listings` (
	`artifact_id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`version_id` text NOT NULL,
	`policy_generation` integer NOT NULL,
	`lifecycle_generation` integer NOT NULL,
	`category` text NOT NULL,
	`byline` text NOT NULL,
	`profile_id` text NOT NULL,
	`listed_at` integer NOT NULL,
	`opens` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`version_id`) REFERENCES `versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `gallery_owner_idx` ON `gallery_listings` (`owner_id`,`byline`);--> statement-breakpoint
CREATE INDEX `gallery_recent_idx` ON `gallery_listings` (`listed_at`,`artifact_id`);--> statement-breakpoint
CREATE INDEX `gallery_popular_idx` ON `gallery_listings` (`opens`,`listed_at`,`artifact_id`);--> statement-breakpoint
CREATE INDEX `gallery_profile_idx` ON `gallery_listings` (`profile_id`,`listed_at`);--> statement-breakpoint
CREATE INDEX `gallery_version_idx` ON `gallery_listings` (`version_id`);--> statement-breakpoint
CREATE TABLE `inbox_reads` (
	`user_id` text NOT NULL,
	`space_id` text NOT NULL,
	`read_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `space_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `semantic_consent` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`personal_id` text,
	`workspace_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`personal_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "semantic_owner" CHECK(("semantic_consent"."personal_id" is not null and "semantic_consent"."personal_id" = "semantic_consent"."owner_id" and "semantic_consent"."workspace_id" is null) or ("semantic_consent"."workspace_id" is not null and "semantic_consent"."workspace_id" = "semantic_consent"."owner_id" and "semantic_consent"."personal_id" is null))
);
--> statement-breakpoint
ALTER TABLE `annotation_messages` ADD `posted_via` text;