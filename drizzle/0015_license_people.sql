CREATE TABLE `license_people` (
	`license_id` integer NOT NULL,
	`person` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	PRIMARY KEY(`license_id`, `person`),
	FOREIGN KEY (`license_id`) REFERENCES `licenses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `licenses` ADD `assign_to` text DEFAULT 'device' NOT NULL;