ALTER TABLE `source_transactions` RENAME COLUMN `source_type` TO `statement_type`;
--> statement-breakpoint
ALTER TABLE `source_transactions` RENAME COLUMN `flow_category` TO `flow_display`;
--> statement-breakpoint
ALTER TABLE `source_transactions` RENAME COLUMN `direction` TO `flow_direction`;
--> statement-breakpoint
ALTER TABLE `ordered_reconciliation_groups` RENAME COLUMN `flow_category` TO `flow_kind`;
--> statement-breakpoint
DROP INDEX IF EXISTS `source_transactions_flow_category_idx`;
--> statement-breakpoint
CREATE INDEX `source_transactions_flow_display_idx` ON `source_transactions` (`flow_display`);
