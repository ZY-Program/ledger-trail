import type { ImportPreviewResponse } from "@/domain/ledger/contracts";
import type { AdapterParseResult } from "@/infrastructure/statements/types";

export interface CachedPreviewFile {
  token: string;
  name: string;
  size: number;
  hash: string;
  bytes: Buffer;
  parsed?: AdapterParseResult;
}

export interface CachedImportPreview {
  id: string;
  createdAt: number;
  response: ImportPreviewResponse;
  files: CachedPreviewFile[];
}

export interface CommitImportOptions {
  accountMappings?: Record<string, number>;
  databasePath?: string;
  dataDirectory?: string;
}

export type { CommitFileResult, CommitImportResult, ImportCommitOutcome, ImportRecovery } from "@/domain/ledger/import-results";
