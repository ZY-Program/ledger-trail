ALTER TABLE `source_transactions` ADD `flow_category` text;
--> statement-breakpoint
CREATE INDEX `source_transactions_flow_category_idx` ON `source_transactions` (`flow_category`);
