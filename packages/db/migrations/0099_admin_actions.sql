-- The admin panel's actions (decision 0030, second delivery): new kinds, the reason, the outcome
-- and the idempotency key. The copy reads only the columns the old table has.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_admin_events` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`actor_email` text NOT NULL,
	`kind` text NOT NULL,
	`target_id` text,
	`reason` text,
	`outcome` text,
	`idempotency_key` text,
	CONSTRAINT "admin_events_kind" CHECK("__new_admin_events"."kind" in ('view.user', 'view.workspace', 'view.artifact', 'view.report', 'search.users', 'search.workspaces', 'search.artifacts', 'preview.notice', 'action.set-plan', 'action.remove-plan', 'action.suspend-artifact', 'action.reinstate-artifact', 'action.suspend-account', 'action.reinstate-account', 'action.suspend-brand', 'action.reinstate-brand', 'action.send-statement', 'action.withhold-attachment', 'action.reinstate-attachment', 'action.remove-attachment', 'action.hold-artifact', 'action.release-hold', 'action.resolve-report', 'action.workspace-create', 'action.workspace-delete', 'action.lift-email-suppression', 'action.revoke-service-token', 'action.revoke-scim-token', 'action.detach-domain', 'action.block-domain', 'action.unblock-domain', 'action.budget-override', 'action.data-rights-resolve')),
	CONSTRAINT "admin_events_outcome" CHECK("__new_admin_events"."outcome" is null or "__new_admin_events"."outcome" in ('pending', 'done', 'refused', 'failed'))
);
--> statement-breakpoint
INSERT INTO `__new_admin_events`("id", "at", "actor_email", "kind", "target_id") SELECT "id", "at", "actor_email", "kind", "target_id" FROM `admin_events`;--> statement-breakpoint
DROP TABLE `admin_events`;--> statement-breakpoint
ALTER TABLE `__new_admin_events` RENAME TO `admin_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `admin_events_at_idx` ON `admin_events` (`at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `admin_events_idempotency_idx` ON `admin_events` (`idempotency_key`) WHERE "admin_events"."idempotency_key" is not null;