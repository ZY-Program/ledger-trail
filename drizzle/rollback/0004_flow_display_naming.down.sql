-- 回滚 0004：把列名恢复为重构前的命名。
-- 说明：本文件放在 drizzle/rollback 子目录，应用启动时的迁移器只扫描 drizzle/ 根目录下的 *.sql，
-- 因此它不会被自动执行。需要回滚时手动执行：
--   node --experimental-sqlite -e "..."  或  sqlite3 data/ledger.db < drizzle/rollback/0004_flow_display_naming.down.sql

ALTER TABLE `source_transactions` RENAME COLUMN `statement_type` TO `source_type`;
--> statement-breakpoint
ALTER TABLE `source_transactions` RENAME COLUMN `flow_display` TO `flow_category`;
--> statement-breakpoint
ALTER TABLE `source_transactions` RENAME COLUMN `flow_direction` TO `direction`;
--> statement-breakpoint
ALTER TABLE `ordered_reconciliation_groups` RENAME COLUMN `flow_kind` TO `flow_category`;
--> statement-breakpoint
DROP INDEX IF EXISTS `source_transactions_flow_display_idx`;
--> statement-breakpoint
CREATE INDEX `source_transactions_flow_category_idx` ON `source_transactions` (`flow_category`);
