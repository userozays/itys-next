ALTER TABLE `companies` ADD `notify_emails` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `notifications` ADD `recipients` text;