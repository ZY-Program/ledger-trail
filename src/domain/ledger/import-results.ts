import type { ImportExclusionSummary, ImportPreviewResponse, SourceKind } from "./contracts";

export interface CommitFileResult {
  token: string;
  fileName: string;
  source?: SourceKind;
  importFileId?: number;
  accountId?: number;
  insertedRows: number;
  updatedRows: number;
  duplicateRows: number;
  rejectedRows: number;
  excludedRows: number;
  exclusions: ImportExclusionSummary[];
  duplicateFile: boolean;
}

export interface CommitImportResult {
  batchId: number | null;
  status: "committed";
  files: CommitFileResult[];
  insertedRows: number;
  updatedRows: number;
  duplicateRows: number;
  rejectedRows: number;
  excludedRows: number;
  exclusions: ImportExclusionSummary[];
}

export type ImportReconciliationSummary = { generated: number; pending: number; autoConfirmed: number; matchedPlatformBankPairs: number; matchedInvestmentRecords: number };
export type ImportCommitOutcome = CommitImportResult & { reconciliation: ImportReconciliationSummary };
export type ImportRecovery = { state: "pending"; preview: ImportPreviewResponse } | { state: "committed"; result: ImportCommitOutcome };
