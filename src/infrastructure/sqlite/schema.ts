import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import type { AccountKind, EventKind, FlowDirection, FlowDisplay, FlowKind, ReviewStatus, SourceKind, TransactionStatus } from "@/domain/ledger/contracts";

const timestamps = {
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
};

export const accounts = sqliteTable(
  "accounts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    kind: text("kind").$type<AccountKind>().notNull(),
    source: text("source").$type<SourceKind>(),
    institution: text("institution"),
    accountHint: text("account_hint"),
    currency: text("currency").notNull().default("CNY"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("accounts_source_hint_unique").on(table.source, table.accountHint),
    index("accounts_kind_idx").on(table.kind),
  ],
);

export const importBatches = sqliteTable("import_batches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  status: text("status").$type<"committed" | "failed">().notNull().default("committed"),
  fileCount: integer("file_count").notNull().default(0),
  validRows: integer("valid_rows").notNull().default(0),
  rejectedRows: integer("rejected_rows").notNull().default(0),
  duplicateRows: integer("duplicate_rows").notNull().default(0),
  errorMessage: text("error_message"),
  committedAt: text("committed_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const importFiles = sqliteTable(
  "import_files",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    batchId: integer("batch_id").notNull().references(() => importBatches.id, { onDelete: "cascade" }),
    accountId: integer("account_id").notNull().references(() => accounts.id, { onDelete: "restrict" }),
    originalName: text("original_name").notNull(),
    fileSize: integer("file_size").notNull(),
    fileHash: text("file_hash").notNull(),
    storedPath: text("stored_path").notNull(),
    source: text("source").$type<SourceKind>().notNull(),
    sourceLabel: text("source_label").notNull(),
    accountHint: text("account_hint").notNull(),
    encoding: text("encoding").notNull(),
    dateFrom: text("date_from"),
    dateTo: text("date_to"),
    validRows: integer("valid_rows").notNull().default(0),
    rejectedRows: integer("rejected_rows").notNull().default(0),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("import_files_hash_unique").on(table.fileHash), index("import_files_batch_idx").on(table.batchId)],
);

export const rawRows = sqliteTable(
  "raw_rows",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    importFileId: integer("import_file_id").notNull().references(() => importFiles.id, { onDelete: "cascade" }),
    rowNumber: integer("row_number").notNull(),
    rowHash: text("row_hash").notNull(),
    rawJson: text("raw_json").notNull(),
    parseStatus: text("parse_status").$type<"valid" | "rejected" | "duplicate" | "excluded">().notNull(),
    issue: text("issue"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("raw_rows_file_row_unique").on(table.importFileId, table.rowNumber), index("raw_rows_hash_idx").on(table.rowHash)],
);

export const sourceTransactions = sqliteTable(
  "source_transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    importFileId: integer("import_file_id").notNull().references(() => importFiles.id, { onDelete: "restrict" }),
    primaryRawRowId: integer("primary_raw_row_id").references(() => rawRows.id, { onDelete: "set null" }),
    accountId: integer("account_id").notNull().references(() => accounts.id, { onDelete: "restrict" }),
    source: text("source").$type<SourceKind>().notNull(),
    sourceLabel: text("source_label").notNull(),
    sourceIdentity: text("source_identity"),
    externalId: text("external_id"),
    merchantOrderId: text("merchant_order_id"),
    accountHint: text("account_hint"),
    occurredAt: text("occurred_at").notNull(),
    postedAt: text("posted_at"),
    flowDirection: text("flow_direction").$type<FlowDirection>().notNull(),
    status: text("status").$type<TransactionStatus>().notNull(),
    statementType: text("statement_type").notNull(),
    flowDisplay: text("flow_display").$type<FlowDisplay>(),
    counterparty: text("counterparty").notNull().default(""),
    description: text("description").notNull().default(""),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull().default("CNY"),
    paymentMethod: text("payment_method"),
    note: text("note"),
    rowHash: text("row_hash").notNull(),
    semanticFingerprint: text("semantic_fingerprint").notNull(),
    possibleDuplicate: integer("possible_duplicate", { mode: "boolean" }).notNull().default(false),
    duplicateOfId: integer("duplicate_of_id"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("source_transactions_identity_unique").on(table.sourceIdentity),
    index("source_transactions_account_date_idx").on(table.accountId, table.occurredAt),
    index("source_transactions_match_idx").on(table.currency, table.amountMinor, table.occurredAt),
    index("source_transactions_fingerprint_idx").on(table.semanticFingerprint),
    index("source_transactions_flow_display_idx").on(table.flowDisplay),
  ],
);

export const sourceTransactionEvidence = sqliteTable(
  "source_transaction_evidence",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sourceTransactionId: integer("source_transaction_id").notNull().references(() => sourceTransactions.id, { onDelete: "cascade" }),
    rawRowId: integer("raw_row_id").notNull().references(() => rawRows.id, { onDelete: "cascade" }),
    observedAt: text("observed_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("source_transaction_evidence_raw_unique").on(table.rawRowId), index("source_transaction_evidence_transaction_idx").on(table.sourceTransactionId)],
);

export const orderedReconciliationGroups = sqliteTable(
  "ordered_reconciliation_groups",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupKey: text("group_key").notNull(),
    bankAccountId: integer("bank_account_id").references(() => accounts.id, { onDelete: "restrict" }),
    platformSource: text("platform_source").$type<Extract<SourceKind, "wechat" | "alipay">>(),
    occurredDate: text("occurred_date").notNull(),
    currency: text("currency").notNull(),
    orientation: text("orientation").$type<"ascending" | "descending">(),
    status: text("status").$type<ReviewStatus>().notNull().default("pending"),
    decisionSource: text("decision_source").$type<"engine" | "user">().notNull().default("engine"),
    issueCode: text("issue_code"),
    issueMessage: text("issue_message"),
    failurePlatformSequence: integer("failure_platform_sequence"),
    failureBankSequence: integer("failure_bank_sequence"),
    evidenceJson: text("evidence_json").notNull(),
    reviewKind: text("review_kind").$type<"ordered" | "flow_pair" | "investment_pair">().notNull().default("ordered"),
    flowKind: text("flow_kind").$type<Extract<FlowKind, "withdrawal" | "recharge" | "investment_in" | "investment_out">>(),
    decidedAt: text("decided_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("ordered_reconciliation_groups_key_unique").on(table.groupKey),
    index("ordered_reconciliation_groups_status_idx").on(table.status),
    index("ordered_reconciliation_groups_kind_status_idx").on(table.reviewKind, table.status),
    index("ordered_reconciliation_groups_account_date_idx").on(table.bankAccountId, table.occurredDate),
  ],
);

export const orderedReconciliationMembers = sqliteTable(
  "ordered_reconciliation_members",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupId: integer("group_id").notNull().references(() => orderedReconciliationGroups.id, { onDelete: "cascade" }),
    sourceTransactionId: integer("source_transaction_id").notNull().references(() => sourceTransactions.id, { onDelete: "restrict" }),
    role: text("role").$type<"platform" | "bank">().notNull(),
    sequence: integer("sequence").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("ordered_reconciliation_members_group_source_unique").on(table.groupId, table.sourceTransactionId), index("ordered_reconciliation_members_source_idx").on(table.sourceTransactionId)],
);

export const orderedReconciliationAllocations = sqliteTable(
  "ordered_reconciliation_allocations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    groupId: integer("group_id").notNull().references(() => orderedReconciliationGroups.id, { onDelete: "cascade" }),
    platformTransactionId: integer("platform_transaction_id").notNull().references(() => sourceTransactions.id, { onDelete: "restrict" }),
    bankTransactionId: integer("bank_transaction_id").notNull().references(() => sourceTransactions.id, { onDelete: "restrict" }),
    allocatedMinor: integer("allocated_minor").notNull(),
    platformSequence: integer("platform_sequence").notNull(),
    bankSequence: integer("bank_sequence").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("ordered_reconciliation_allocations_group_platform_unique").on(table.groupId, table.platformTransactionId), index("ordered_reconciliation_allocations_bank_idx").on(table.bankTransactionId)],
);

export const economicEvents = sqliteTable(
  "economic_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind").$type<EventKind>().notNull(),
    eventDate: text("event_date").notNull(),
    description: text("description").notNull(),
    status: text("status").$type<"draft" | "confirmed" | "void">().notNull().default("draft"),
    currency: text("currency").notNull().default("CNY"),
    amountMinor: integer("amount_minor").notNull(),
    note: text("note"),
    isManual: integer("is_manual", { mode: "boolean" }).notNull().default(false),
    ...timestamps,
  },
  (table) => [index("economic_events_date_idx").on(table.eventDate), index("economic_events_status_idx").on(table.status)],
);

export const eventTransactions = sqliteTable(
  "event_transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    eventId: integer("event_id").notNull().references(() => economicEvents.id, { onDelete: "cascade" }),
    sourceTransactionId: integer("source_transaction_id").notNull().references(() => sourceTransactions.id, { onDelete: "restrict" }),
    allocatedMinor: integer("allocated_minor").notNull(),
    role: text("role").notNull().default("primary"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("event_transactions_event_source_unique").on(table.eventId, table.sourceTransactionId), index("event_transactions_source_idx").on(table.sourceTransactionId)],
);

export const postings = sqliteTable(
  "postings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    eventId: integer("event_id").notNull().references(() => economicEvents.id, { onDelete: "cascade" }),
    accountId: integer("account_id").notNull().references(() => accounts.id, { onDelete: "restrict" }),
    side: text("side").$type<"debit" | "credit">().notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull().default("CNY"),
    memo: text("memo"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("postings_event_idx").on(table.eventId), index("postings_account_idx").on(table.accountId)],
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    entityType: text("entity_type").notNull(),
    entityId: integer("entity_id").notNull(),
    action: text("action").notNull(),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("audit_logs_entity_idx").on(table.entityType, table.entityId)],
);

export const importWorkflows = sqliteTable("import_workflows", {
  id: text("id").primaryKey().notNull(),
  state: text("state").$type<"pending" | "committed">().notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  payload: text("payload").notNull(),
  mappingKey: text("mapping_key"),
}, table => [index("import_workflows_expiry_idx").on(table.expiresAt)]);

export const schema = {
  importWorkflows,
  accounts,
  importBatches,
  importFiles,
  rawRows,
  sourceTransactions,
  sourceTransactionEvidence,
  orderedReconciliationGroups,
  orderedReconciliationMembers,
  orderedReconciliationAllocations,
  economicEvents,
  eventTransactions,
  postings,
  auditLogs,
};

export type Account = typeof accounts.$inferSelect;
export type SourceTransaction = typeof sourceTransactions.$inferSelect;
export type EconomicEvent = typeof economicEvents.$inferSelect;
