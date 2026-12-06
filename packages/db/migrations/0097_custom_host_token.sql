ALTER TABLE `artifacts` ADD `custom_host_token` text;--> statement-breakpoint
-- Bindings made before the column take the token of their active row where the global table is in
-- the same database (the default region); elsewhere they stay null, which matches any token, until
-- the scheduled check's stray-binding scan gives them one (decision 0006, "Attachment tokens").
UPDATE `artifacts` SET `custom_host_token` = (SELECT `custom_domains`.`token` FROM `custom_domains` WHERE `custom_domains`.`hostname` = `artifacts`.`custom_host` AND `custom_domains`.`artifact_id` = `artifacts`.`id` AND `custom_domains`.`state` = 'active') WHERE `custom_host` IS NOT NULL;
