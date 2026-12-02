ALTER TABLE `assets` ADD `connected_to_id` integer REFERENCES assets(id);--> statement-breakpoint
CREATE INDEX `assets_connected_to` ON `assets` (`connected_to_id`);