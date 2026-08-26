import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import type { FlowDirection, SourceKind, TransactionStatus } from "@/domain/ledger/contracts";
import { closeDatabase, initializeDatabase } from "@/infrastructure/sqlite";

const originalDatabasePath = process.env.LEDGER_DATABASE_PATH;
const originalDataDirectory = process.env.LEDGER_DATA_DIRECTORY;
const temporaryDirectories = new Set<string>();
let identity = 0;

export interface TestLedger {
  directory: string;
  databasePath: string;
  sqlite: DatabaseSync;
}

export function createTestLedger(prefix = "billing-analyzer-test-"): TestLedger {
  const directory = mkdtempSync(path.join(tmpdir(), prefix));
  const databasePath = path.join(directory, "billing-analyzer.db");
  temporaryDirectories.add(directory);
  process.env.LEDGER_DATABASE_PATH = databasePath;
  process.env.LEDGER_DATA_DIRECTORY = directory;
  const { sqlite } = initializeDatabase({ path: databasePath });
  return { directory, databasePath, sqlite };
}

export function cleanupTestLedgers(): void {
  closeDatabase();
  for (const directory of temporaryDirectories) rmSync(directory, { recursive: true, force: true });
  temporaryDirectories.clear();
  if (originalDatabasePath === undefined) delete process.env.LEDGER_DATABASE_PATH;
  else process.env.LEDGER_DATABASE_PATH = originalDatabasePath;
  if (originalDataDirectory === undefined) delete process.env.LEDGER_DATA_DIRECTORY;
  else process.env.LEDGER_DATA_DIRECTORY = originalDataDirectory;
}

export function insertAccount(
  sqlite: DatabaseSync,
  input: { name: string; kind?: "asset" | "liability"; source?: SourceKind; accountHint?: string },
): number {
  return Number(
    sqlite
      .prepare("INSERT INTO accounts (name, kind, source, account_hint) VALUES (?, ?, ?, ?)")
      .run(input.name, input.kind ?? "asset", input.source ?? null, input.accountHint ?? null).lastInsertRowid,
  );
}

export function insertImportFile(
  sqlite: DatabaseSync,
  input: { accountId: number; source: SourceKind; dateFrom?: string; dateTo?: string },
): number {
  identity += 1;
  const batchId = Number(
    sqlite.prepare("INSERT INTO import_batches (file_count, valid_rows) VALUES (1, 0)").run().lastInsertRowid,
  );
  return Number(
    sqlite
      .prepare(
        `INSERT INTO import_files
          (batch_id, account_id, original_name, file_size, file_hash, stored_path, source,
           source_label, account_hint, encoding, date_from, date_to)
         VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 'utf-8', ?, ?)`,
      )
      .run(
        batchId,
        input.accountId,
        `synthetic-${identity}.csv`,
        `synthetic-hash-${identity}`,
        `imports/synthetic-${identity}.csv`,
        input.source,
        input.source,
        `synthetic-${identity}`,
        input.dateFrom ?? null,
        input.dateTo ?? null,
      ).lastInsertRowid,
  );
}

export function insertSourceTransaction(
  sqlite: DatabaseSync,
  input: {
    importFileId: number;
    accountId: number;
    source: SourceKind;
    rowNumber?: number;
    occurredAt?: string;
    flowDirection?: FlowDirection;
    status?: TransactionStatus;
    statementType?: string;
    counterparty?: string;
    description?: string;
    amountMinor?: number;
    currency?: string;
    paymentMethod?: string;
    externalId?: string;
    merchantOrderId?: string;
  },
): number {
  identity += 1;
  const rowHash = `synthetic-row-${identity}`;
  const rawRowId = Number(
    sqlite
      .prepare(
        `INSERT INTO raw_rows
          (import_file_id, row_number, row_hash, raw_json, parse_status)
         VALUES (?, ?, ?, '{}', 'valid')`,
      )
      .run(input.importFileId, input.rowNumber ?? identity, rowHash).lastInsertRowid,
  );
  return Number(
    sqlite
      .prepare(
        `INSERT INTO source_transactions
          (import_file_id, primary_raw_row_id, account_id, source, source_label, external_id,
           merchant_order_id, occurred_at, flow_direction, status, statement_type, counterparty,
           description, amount_minor, currency, payment_method, row_hash, semantic_fingerprint)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.importFileId,
        rawRowId,
        input.accountId,
        input.source,
        input.source,
        input.externalId ?? null,
        input.merchantOrderId ?? null,
        input.occurredAt ?? "2026-06-18T09:00:00",
        input.flowDirection ?? "out",
        input.status ?? "settled",
        input.statementType ?? "source evidence",
        input.counterparty ?? "Synthetic Merchant",
        input.description ?? "Synthetic Description",
        input.amountMinor ?? 600,
        input.currency ?? "CNY",
        input.paymentMethod ?? null,
        rowHash,
        `synthetic-fingerprint-${identity}`,
      ).lastInsertRowid,
  );
}
