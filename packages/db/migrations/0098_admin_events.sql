CREATE TABLE `admin_events` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`actor_email` text NOT NULL,
	`kind` text NOT NULL,
	`target_id` text,
	CONSTRAINT "admin_events_kind" CHECK("admin_events"."kind" in ('view.user', 'view.workspace', 'view.artifact', 'view.report', 'search.users', 'search.workspaces', 'search.artifacts'))
);
--> statement-breakpoint
CREATE INDEX `admin_events_at_idx` ON `admin_events` (`at`,`id`);