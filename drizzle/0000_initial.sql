CREATE TABLE `accounts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text NOT NULL,
  `kind` text NOT NULL,
  `source` text,
  `institution` text,
  `account_hint` text,
  `currency` text DEFAULT 'CNY' NOT NULL,
  `is_default` integer DEFAULT false NOT NULL,
  `is_archived` integer DEFAULT false NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_source_hint_unique` ON `accounts` (`source`, `account_hint`);
--> statement-breakpoint
CREATE INDEX `accounts_kind_idx` ON `accounts` (`kind`);
--> statement-breakpoint
CREATE TABLE `import_batches` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `status` text DEFAULT 'committed' NOT NULL,
  `file_count` integer DEFAULT 0 NOT NULL,
  `valid_rows` integer DEFAULT 0 NOT NULL,
  `rejected_rows` integer DEFAULT 0 NOT NULL,
  `duplicate_rows` integer DEFAULT 0 NOT NULL,
  `error_message` text,
  `committed_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `import_files` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `batch_id` integer NOT NULL,
  `account_id` integer NOT NULL,
  `original_name` text NOT NULL,
  `file_size` integer NOT NULL,
  `file_hash` text NOT NULL,
  `stored_path` text NOT NULL,
  `source` text NOT NULL,
  `source_label` text NOT NULL,
  `account_hint` text NOT NULL,
  `encoding` text NOT NULL,
  `date_from` text,
  `date_to` text,
  `valid_rows` integer DEFAULT 0 NOT NULL,
  `rejected_rows` integer DEFAULT 0 NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`batch_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_files_hash_unique` ON `import_files` (`file_hash`);
--> statement-breakpoint
CREATE INDEX `import_files_batch_idx` ON `import_files` (`batch_id`);
--> statement-breakpoint
CREATE TABLE `raw_rows` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `import_file_id` integer NOT NULL,
  `row_number` integer NOT NULL,
  `row_hash` text NOT NULL,
  `raw_json` text NOT NULL,
  `parse_status` text NOT NULL,
  `issue` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`import_file_id`) REFERENCES `import_files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `raw_rows_file_row_unique` ON `raw_rows` (`import_file_id`, `row_number`);
--> statement-breakpoint
CREATE INDEX `raw_rows_hash_idx` ON `raw_rows` (`row_hash`);
--> statement-breakpoint
CREATE TABLE `source_transactions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `import_file_id` integer NOT NULL,
  `primary_raw_row_id` integer,
  `account_id` integer NOT NULL,
  `source` text NOT NULL,
  `source_label` text NOT NULL,
  `source_identity` text,
  `external_id` text,
  `merchant_order_id` text,
  `account_hint` text,
  `occurred_at` text NOT NULL,
  `posted_at` text,
  `direction` text NOT NULL,
  `status` text NOT NULL,
  `source_type` text NOT NULL,
  `counterparty` text DEFAULT '' NOT NULL,
  `description` text DEFAULT '' NOT NULL,
  `amount_minor` integer NOT NULL,
  `currency` text DEFAULT 'CNY' NOT NULL,
  `payment_method` text,
  `note` text,
  `row_hash` text NOT NULL,
  `semantic_fingerprint` text NOT NULL,
  `possible_duplicate` integer DEFAULT false NOT NULL,
  `duplicate_of_id` integer,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`import_file_id`) REFERENCES `import_files`(`id`) ON UPDATE no action ON DELETE restrict,
  FOREIGN KEY (`primary_raw_row_id`) REFERENCES `raw_rows`(`id`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `source_transactions_identity_unique` ON `source_transactions` (`source_identity`);
--> statement-breakpoint
CREATE INDEX `source_transactions_account_date_idx` ON `source_transactions` (`account_id`, `occurred_at`);
--> statement-breakpoint
CREATE INDEX `source_transactions_match_idx` ON `source_transactions` (`currency`, `amount_minor`, `occurred_at`);
--> statement-breakpoint
CREATE INDEX `source_transactions_fingerprint_idx` ON `source_transactions` (`semantic_fingerprint`);
--> statement-breakpoint
CREATE TABLE `source_transaction_evidence` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `source_transaction_id` integer NOT NULL,
  `raw_row_id` integer NOT NULL,
  `observed_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`source_transaction_id`) REFERENCES `source_transactions`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`raw_row_id`) REFERENCES `raw_rows`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `source_transaction_evidence_raw_unique` ON `source_transaction_evidence` (`raw_row_id`);
--> statement-breakpoint
CREATE INDEX `source_transaction_evidence_transaction_idx` ON `source_transaction_evidence` (`source_transaction_id`);
--> statement-breakpoint
CREATE TABLE `ordered_reconciliation_groups` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `group_key` text NOT NULL,
  `bank_account_id` integer,
  `platform_source` text,
  `occurred_date` text NOT NULL,
  `currency` text NOT NULL,
  `orientation` text,
  `status` text DEFAULT 'pending' NOT NULL,
  `decision_source` text DEFAULT 'engine' NOT NULL,
  `issue_code` text,
  `issue_message` text,
  `failure_platform_sequence` integer,
  `failure_bank_sequence` integer,
  `evidence_json` text NOT NULL,
  `decided_at` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`bank_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ordered_reconciliation_groups_key_unique` ON `ordered_reconciliation_groups` (`group_key`);
--> statement-breakpoint
CREATE INDEX `ordered_reconciliation_groups_status_idx` ON `ordered_reconciliation_groups` (`status`);
--> statement-breakpoint
CREATE INDEX `ordered_reconciliation_groups_account_date_idx` ON `ordered_reconciliation_groups` (`bank_account_id`, `occurred_date`);
--> statement-breakpoint
CREATE TABLE `ordered_reconciliation_members` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `group_id` integer NOT NULL,
  `source_transaction_id` integer NOT NULL,
  `role` text NOT NULL,
  `sequence` integer NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`group_id`) REFERENCES `ordered_reconciliation_groups`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`source_transaction_id`) REFERENCES `source_transactions`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ordered_reconciliation_members_group_source_unique` ON `ordered_reconciliation_members` (`group_id`, `source_transaction_id`);
--> statement-breakpoint
CREATE INDEX `ordered_reconciliation_members_source_idx` ON `ordered_reconciliation_members` (`source_transaction_id`);
--> statement-breakpoint
CREATE TABLE `ordered_reconciliation_allocations` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `group_id` integer NOT NULL,
  `platform_transaction_id` integer NOT NULL,
  `bank_transaction_id` integer NOT NULL,
  `allocated_minor` integer NOT NULL,
  `platform_sequence` integer NOT NULL,
  `bank_sequence` integer NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`group_id`) REFERENCES `ordered_reconciliation_groups`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`platform_transaction_id`) REFERENCES `source_transactions`(`id`) ON UPDATE no action ON DELETE restrict,
  FOREIGN KEY (`bank_transaction_id`) REFERENCES `source_transactions`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ordered_reconciliation_allocations_group_platform_unique` ON `ordered_reconciliation_allocations` (`group_id`, `platform_transaction_id`);
--> statement-breakpoint
CREATE INDEX `ordered_reconciliation_allocations_bank_idx` ON `ordered_reconciliation_allocations` (`bank_transaction_id`);
--> statement-breakpoint
CREATE TABLE `economic_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `kind` text NOT NULL,
  `event_date` text NOT NULL,
  `description` text NOT NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `currency` text DEFAULT 'CNY' NOT NULL,
  `amount_minor` integer NOT NULL,
  `note` text,
  `is_manual` integer DEFAULT false NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `economic_events_date_idx` ON `economic_events` (`event_date`);
--> statement-breakpoint
CREATE INDEX `economic_events_status_idx` ON `economic_events` (`status`);
--> statement-breakpoint
CREATE TABLE `event_transactions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `event_id` integer NOT NULL,
  `source_transaction_id` integer NOT NULL,
  `allocated_minor` integer NOT NULL,
  `role` text DEFAULT 'primary' NOT NULL,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`event_id`) REFERENCES `economic_events`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`source_transaction_id`) REFERENCES `source_transactions`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_transactions_event_source_unique` ON `event_transactions` (`event_id`, `source_transaction_id`);
--> statement-breakpoint
CREATE INDEX `event_transactions_source_idx` ON `event_transactions` (`source_transaction_id`);
--> statement-breakpoint
CREATE TABLE `postings` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `event_id` integer NOT NULL,
  `account_id` integer NOT NULL,
  `side` text NOT NULL,
  `amount_minor` integer NOT NULL,
  `currency` text DEFAULT 'CNY' NOT NULL,
  `memo` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  FOREIGN KEY (`event_id`) REFERENCES `economic_events`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `postings_event_idx` ON `postings` (`event_id`);
--> statement-breakpoint
CREATE INDEX `postings_account_idx` ON `postings` (`account_id`);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `entity_type` text NOT NULL,
  `entity_id` integer NOT NULL,
  `action` text NOT NULL,
  `before_json` text,
  `after_json` text,
  `created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entity_type`, `entity_id`);
--> statement-breakpoint
INSERT INTO `accounts` (`name`, `kind`, `institution`, `currency`, `is_default`)
VALUES ('现金', 'asset', 'cash', 'CNY', 1);
