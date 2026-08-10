ALTER TABLE `ordered_reconciliation_groups` ADD `review_kind` text NOT NULL DEFAULT 'ordered';
--> statement-breakpoint
ALTER TABLE `ordered_reconciliation_groups` ADD `flow_category` text;
--> statement-breakpoint
CREATE INDEX `ordered_reconciliation_groups_kind_status_idx`
  ON `ordered_reconciliation_groups` (`review_kind`, `status`);
