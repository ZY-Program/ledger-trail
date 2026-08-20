import type {
  ImportExclusion,
  ParseIssue,
  ParsedTransaction,
  SourceKind,
} from "@/domain/ledger/contracts";

export interface ImportFileInput {
  name: string;
  data: Buffer | Uint8Array | ArrayBuffer;
  size?: number;
  type?: string;
}

export type UploadLike = ImportFileInput | File;

export interface TabularRow {
  number: number;
  cells: string[];
}

export interface TabularDocument {
  fileName: string;
  encoding: string;
  format: "csv" | "xlsx";
  rows: TabularRow[];
}

export interface AdapterDetection {
  confidence: number;
  reason: string;
}

export interface ParsedImportRow {
  rowNumber: number;
  rowHash: string;
  raw: Record<string, unknown>;
  transaction?: ParsedTransaction;
  excludedTransaction?: ParsedTransaction;
  exclusion?: ImportExclusion;
  issue?: string;
}

export interface AdapterParseResult {
  source: SourceKind;
  sourceLabel: string;
  accountHint?: string;
  encoding: string;
  rows: ParsedImportRow[];
  transactions: ParsedTransaction[];
  issues: ParseIssue[];
}

export interface StatementAdapter {
  readonly id: SourceKind;
  readonly sourceLabel: string;
  detect(document: TabularDocument): AdapterDetection;
  extractAccountHint(document: TabularDocument): string | undefined;
  parse(document: TabularDocument): AdapterParseResult;
}
