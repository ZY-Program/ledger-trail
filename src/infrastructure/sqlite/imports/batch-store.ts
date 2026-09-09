import type { DatabaseSync } from "node:sqlite";
import type { ParsedTransaction } from "@/domain/ledger/contracts";
import { classifyFlowDisplay } from "@/domain/ledger/flow-display";
import { semanticFingerprint, sourceIdentity } from "@/infrastructure/statements/helpers";
import { summarizeImportExclusions } from "@/infrastructure/statements/exclusions";
import type { CachedImportPreview, CachedPreviewFile, CommitFileResult, CommitImportResult } from "./types";

export class ImportMappingError extends Error {}

export function isDuplicateFile(sqlite: DatabaseSync, fileHash: string): boolean {
  return Boolean(sqlite.prepare("SELECT 1 FROM import_files WHERE file_hash = ? LIMIT 1").get(fileHash));
}

function ensureAccount(sqlite: DatabaseSync, file: CachedPreviewFile, mappedAccountId: number | undefined): number {
  if (!file.parsed?.accountHint) throw new ImportMappingError(`${file.name} 缺少账户信息`);
  if (mappedAccountId !== undefined) {
    const mapped = sqlite.prepare("SELECT id FROM accounts WHERE id = ? AND is_archived = 0").get(mappedAccountId) as
      | { id: number }
      | undefined;
    if (!mapped) throw new ImportMappingError(`${file.name} 指定的账户不存在或已归档`);
    return mapped.id;
  }

  const existing = sqlite
    .prepare("SELECT id, is_archived AS archived FROM accounts WHERE source = ? AND account_hint = ? LIMIT 1")
    .get(file.parsed.source, file.parsed.accountHint) as { id: number; archived: number } | undefined;
  if (existing?.archived) throw new ImportMappingError(`${file.name} 对应的账户已归档，请先恢复或改选其他账户`);
  if (existing) return existing.id;

  const isCredit = file.parsed.source === "icbc_credit_unionpay" || file.parsed.source === "icbc_credit_visa";
  const inserted = sqlite
    .prepare(
      `INSERT INTO accounts
        (name, kind, source, institution, account_hint, currency, is_default)
       VALUES (?, ?, ?, ?, ?, 'CNY', 0)`,
    )
    .run(file.parsed.accountHint, isCredit ? "liability" : "asset", file.parsed.source, file.parsed.sourceLabel, file.parsed.accountHint);
  return Number(inserted.lastInsertRowid);
}

function insertRawRow(
  sqlite: DatabaseSync,
  importFileId: number,
  row: NonNullable<CachedPreviewFile["parsed"]>["rows"][number],
): number {
  const inserted = sqlite
    .prepare(
      `INSERT INTO raw_rows (import_file_id, row_number, row_hash, raw_json, parse_status, issue)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      importFileId, row.rowNumber, row.rowHash, JSON.stringify(row.raw),
      row.transaction ? "valid" : row.exclusion ? "excluded" : "rejected",
      row.issue ?? row.exclusion?.message ?? null,
    );
  return Number(inserted.lastInsertRowid);
}

function transactionValues(
  item: ParsedTransaction,
  importFileId: number,
  rawRowId: number,
  accountId: number,
  identity: string | undefined,
  fingerprint: string,
  duplicateOfId?: number,
): unknown[] {
  return [
    importFileId, rawRowId, accountId, item.source, item.sourceLabel, identity ?? null,
    item.externalId ?? null, item.merchantOrderId ?? null, item.accountHint ?? null, item.occurredAt,
    item.postedAt ?? null, item.flowDirection, item.status, item.statementType, classifyFlowDisplay(item) ?? null,
    item.counterparty, item.description, item.amountMinor, item.currency, item.paymentMethod ?? null,
    item.note ?? null, item.rowHash, fingerprint,
    duplicateOfId ? 1 : 0, duplicateOfId ?? null,
  ];
}

function invalidateManualReviewGroups(sqlite: DatabaseSync, transactionId: number): void {
  const groups = sqlite.prepare(
    `SELECT org.id, org.status, org.decision_source AS decisionSource
     FROM ordered_reconciliation_groups org
     JOIN ordered_reconciliation_members orm ON orm.group_id = org.id
     WHERE orm.source_transaction_id = ?
       AND org.decision_source = 'user'
       AND org.status IN ('confirmed', 'rejected', 'ignored')`,
  ).all(transactionId) as Array<{ id: number; status: string; decisionSource: string }>;
  for (const group of groups) {
    sqlite.prepare(
      `UPDATE ordered_reconciliation_groups
       SET status = 'pending', decision_source = 'engine', issue_code = 'source_changed',
           issue_message = '来源流水已更新，请重新复核。', decided_at = NULL,
           updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    ).run(group.id);
    sqlite.prepare(
      `INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json)
       VALUES ('ordered_reconciliation_group', ?, 'evidence_changed', ?, ?)`,
    ).run(group.id, JSON.stringify(group), JSON.stringify({ status: 'pending', reason: 'source_evidence_changed' }));
  }
}
function updatePlatformTransaction(
  sqlite: DatabaseSync,
  id: number,
  item: ParsedTransaction,
  importFileId: number,
  rawRowId: number,
  accountId: number,
  fingerprint: string,
): void {
  const stored = sqlite.prepare("SELECT semantic_fingerprint AS semanticFingerprint, account_id AS accountId FROM source_transactions WHERE id = ?").get(id) as { semanticFingerprint: string | null; accountId: number } | undefined;
  const evidenceChanged = stored?.semanticFingerprint !== fingerprint || stored.accountId !== accountId;
  sqlite
    .prepare(
      `UPDATE source_transactions SET
        import_file_id = ?, primary_raw_row_id = ?, account_id = ?, source_label = ?,
        external_id = ?, merchant_order_id = ?, account_hint = ?, occurred_at = ?, posted_at = ?,
        flow_direction = ?, status = ?, statement_type = ?, flow_display = ?, counterparty = ?,
        description = ?, amount_minor = ?, currency = ?, payment_method = ?, note = ?,
        row_hash = ?, semantic_fingerprint = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    )
    .run(
      importFileId, rawRowId, accountId, item.sourceLabel, item.externalId ?? null, item.merchantOrderId ?? null,
      item.accountHint ?? null, item.occurredAt, item.postedAt ?? null, item.flowDirection, item.status, item.statementType,
      classifyFlowDisplay(item) ?? null, item.counterparty, item.description, item.amountMinor, item.currency,
      item.paymentMethod ?? null, item.note ?? null, item.rowHash, fingerprint, id,
    );
  if (evidenceChanged) invalidateManualReviewGroups(sqlite, id);
}

function insertSourceTransaction(
  sqlite: DatabaseSync,
  source: ParsedTransaction,
  importFileId: number,
  rawRowId: number,
  accountId: number,
): { id: number; updated: boolean; possibleDuplicate: boolean } {
  const identity = sourceIdentity(source);
  const fingerprint = semanticFingerprint(source);
  if (identity) {
    const existing = sqlite.prepare("SELECT id, semantic_fingerprint AS semanticFingerprint FROM source_transactions WHERE source_identity = ?").get(identity) as
      | { id: number; semanticFingerprint: string | null }
      | undefined;
    if (existing) {
      updatePlatformTransaction(sqlite, existing.id, source, importFileId, rawRowId, accountId, fingerprint);
      sqlite.prepare("UPDATE raw_rows SET parse_status = 'duplicate', issue = ? WHERE id = ?").run("重叠账期：已更新已有平台交易", rawRowId);
      sqlite.prepare("INSERT INTO source_transaction_evidence (source_transaction_id, raw_row_id) VALUES (?, ?)").run(existing.id, rawRowId);
      return { id: existing.id, updated: true, possibleDuplicate: false };
    }
  }

  let duplicateOfId: number | undefined;
  if (!identity) {
    duplicateOfId = (
      sqlite.prepare("SELECT id FROM source_transactions WHERE semantic_fingerprint = ? ORDER BY id LIMIT 1").get(fingerprint) as
        | { id: number }
        | undefined
    )?.id;
    if (duplicateOfId) sqlite.prepare("UPDATE source_transactions SET possible_duplicate = 1 WHERE id = ?").run(duplicateOfId);
  }

  const placeholders = Array.from({ length: 25 }, () => "?").join(", ");
  const inserted = sqlite
    .prepare(
      `INSERT INTO source_transactions (
        import_file_id, primary_raw_row_id, account_id, source, source_label, source_identity,
        external_id, merchant_order_id, account_hint, occurred_at, posted_at, flow_direction, status,
        statement_type, flow_display, counterparty, description, amount_minor, currency, payment_method, note,
        row_hash, semantic_fingerprint, possible_duplicate, duplicate_of_id
      ) VALUES (${placeholders})`,
    )
    .run(...(transactionValues(source, importFileId, rawRowId, accountId, identity, fingerprint, duplicateOfId) as never[]));
  const id = Number(inserted.lastInsertRowid);
  sqlite.prepare("INSERT INTO source_transaction_evidence (source_transaction_id, raw_row_id) VALUES (?, ?)").run(id, rawRowId);
  return { id, updated: false, possibleDuplicate: Boolean(duplicateOfId) };
}

export function saveImportBatch(
  sqlite: DatabaseSync,
  preview: CachedImportPreview,
  accountMappings: Record<string, number> | undefined,
  archive: (file: CachedPreviewFile) => string,
): CommitImportResult {
  const batchInsert = sqlite.prepare("INSERT INTO import_batches (status, file_count) VALUES ('committed', ?)").run(preview.response.files.length);
  const batchId = Number(batchInsert.lastInsertRowid);
  const fileResults: CommitFileResult[] = [];
  let insertedRows = 0;
  let updatedRows = 0;
  let duplicateRows = 0;
  let rejectedRows = 0;
  let excludedRows = 0;
  let importedFileCount = 0;

  for (const file of preview.files) {
    const summary = preview.response.files.find((candidate) => candidate.token === file.token);
    if (!summary || !file.parsed) continue;
    const existingFile = sqlite.prepare("SELECT id FROM import_files WHERE file_hash = ?").get(file.hash) as { id: number } | undefined;
    const fileExclusions = summarizeImportExclusions(file.parsed.rows);
    const fileExcluded = fileExclusions.reduce((sum, exclusion) => sum + exclusion.count, 0);
    if (existingFile) {
      duplicateRows += file.parsed.transactions.length;
      excludedRows += fileExcluded;
      fileResults.push({
        token: file.token, fileName: file.name, source: file.parsed.source, importFileId: existingFile.id,
        insertedRows: 0, updatedRows: 0, duplicateRows: file.parsed.transactions.length, rejectedRows: 0,
        excludedRows: fileExcluded, exclusions: fileExclusions, duplicateFile: true,
      });
      continue;
    }

    const accountId = ensureAccount(sqlite, file, accountMappings?.[file.token]);
    const destination = archive(file);
    const importFileValues = [
      batchId,
      accountId,
      file.name,
      file.size,
      file.hash,
      destination,
      file.parsed.source,
      file.parsed.sourceLabel,
      file.parsed.accountHint,
      file.parsed.encoding,
      summary.dateFrom ?? null,
      summary.dateTo ?? null,
      file.parsed.transactions.length,
      file.parsed.rows.filter((row) => !row.transaction && !row.exclusion).length,
    ] as never[];
    const importFileInsert = sqlite
      .prepare(
        `INSERT INTO import_files (
          batch_id, account_id, original_name, file_size, file_hash, stored_path, source,
          source_label, account_hint, encoding, date_from, date_to, valid_rows, rejected_rows
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(...importFileValues);
    const importFileId = Number(importFileInsert.lastInsertRowid);
    importedFileCount += 1;
    let fileInserted = 0;
    let fileUpdated = 0;
    let fileDuplicates = 0;
    let fileRejected = 0;

    for (const row of file.parsed.rows) {
      const rawRowId = insertRawRow(sqlite, importFileId, row);
      if (row.exclusion) continue;
      if (!row.transaction) {
        fileRejected += 1;
        continue;
      }
      const inserted = insertSourceTransaction(sqlite, row.transaction, importFileId, rawRowId, accountId);
      if (inserted.updated) {
        fileUpdated += 1;
        fileDuplicates += 1;
      } else {
        fileInserted += 1;
        if (inserted.possibleDuplicate) fileDuplicates += 1;
      }
    }

    insertedRows += fileInserted;
    updatedRows += fileUpdated;
    duplicateRows += fileDuplicates;
    rejectedRows += fileRejected;
    excludedRows += fileExcluded;
    fileResults.push({
      token: file.token, fileName: file.name, source: file.parsed.source, importFileId, accountId,
      insertedRows: fileInserted, updatedRows: fileUpdated, duplicateRows: fileDuplicates,
      rejectedRows: fileRejected, excludedRows: fileExcluded, exclusions: fileExclusions, duplicateFile: false,
    });
  }

  if (importedFileCount) {
    sqlite.prepare("UPDATE import_batches SET file_count = ?, valid_rows = ?, rejected_rows = ?, duplicate_rows = ? WHERE id = ?")
      .run(importedFileCount, insertedRows + updatedRows, rejectedRows, duplicateRows, batchId);
  } else {
    sqlite.prepare("DELETE FROM import_batches WHERE id = ?").run(batchId);
  }

  const exclusionMap = new Map<string, CommitFileResult["exclusions"][number]>();
  for (const exclusion of fileResults.flatMap((file) => file.exclusions)) {
    const current = exclusionMap.get(exclusion.code);
    if (current) current.count += exclusion.count;
    else exclusionMap.set(exclusion.code, { ...exclusion });
  }
  return {
    batchId: importedFileCount ? batchId : null, status: "committed" as const, files: fileResults,
    insertedRows, updatedRows, duplicateRows, rejectedRows, excludedRows,
    exclusions: [...exclusionMap.values()],
  };
}

export interface ImportBatchDetails {
  id: number;
  status: string;
  fileCount: number;
  validRows: number;
  rejectedRows: number;
  duplicateRows: number;
  committedAt: string;
  files: Array<Record<string, unknown>>;
}

export function readImportBatch(sqlite: DatabaseSync, batchId: number): ImportBatchDetails | undefined {
  const batch = sqlite
    .prepare(
      `SELECT id, status, file_count AS fileCount, valid_rows AS validRows,
        rejected_rows AS rejectedRows, duplicate_rows AS duplicateRows, committed_at AS committedAt
       FROM import_batches WHERE id = ?`,
    )
    .get(batchId) as Omit<ImportBatchDetails, "files"> | undefined;
  if (!batch) return undefined;
  const files = sqlite
    .prepare(
      `SELECT id, original_name AS fileName, source, source_label AS sourceLabel,
        account_hint AS accountHint, date_from AS dateFrom, date_to AS dateTo,
        valid_rows AS validRows, rejected_rows AS rejectedRows, created_at AS createdAt
       FROM import_files WHERE batch_id = ? ORDER BY id`,
    )
    .all(batchId) as Array<Record<string, unknown>>;
  return { ...batch, files };
}

export function readImportBatches(sqlite: DatabaseSync, limit = 50): Array<Omit<ImportBatchDetails, "files">> {
  return sqlite
    .prepare(
      `SELECT id, status, file_count AS fileCount, valid_rows AS validRows,
        rejected_rows AS rejectedRows, duplicate_rows AS duplicateRows, committed_at AS committedAt
       FROM import_batches ORDER BY id DESC LIMIT ?`,
    )
    .all(Math.max(1, Math.min(limit, 200))) as Array<Omit<ImportBatchDetails, "files">>;
}
