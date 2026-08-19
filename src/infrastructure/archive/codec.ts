import JSZip from "jszip";

export const ARCHIVE_TABLES = [
  "accounts",
  "import_batches",
  "import_files",
  "raw_rows",
  "source_transactions",
  "source_transaction_evidence",
  "ordered_reconciliation_groups",
  "ordered_reconciliation_members",
  "ordered_reconciliation_allocations",
  "economic_events",
  "event_transactions",
  "postings",
  "audit_logs",
] as const;

export type ArchiveTable = (typeof ARCHIVE_TABLES)[number];

export const CSV_TABLES = [
  "source_transactions",
  "ordered_reconciliation_groups",
  "ordered_reconciliation_members",
  "ordered_reconciliation_allocations",
  "economic_events",
  "postings",
  "accounts",
] as const satisfies readonly ArchiveTable[];

type ArchiveRow = Readonly<Record<string, unknown>>;
export type ArchiveSnapshot = Readonly<Partial<Record<ArchiveTable, readonly ArchiveRow[]>>>;

export function encodeJsonArchive(snapshot: ArchiveSnapshot, exportedAt: string): string {
  const tables = Object.fromEntries(ARCHIVE_TABLES.map((table) => [table, snapshot[table] ?? []]));
  return JSON.stringify({ version: 3, exportedAt, tables }, null, 2);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let content = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Keep the legacy prefix rule, including for numeric negatives.
  if (/^[=+\-@]/.test(content)) content = `'${content}`;
  return /[",\r\n]/.test(content) ? `"${content.replaceAll('"', '""')}"` : content;
}

function toCsv(rows: readonly ArchiveRow[]): string {
  if (!rows.length) return "";
  const columns = Object.keys(rows[0]);
  return `\uFEFF${columns.map(csvCell).join(",")}\r\n${rows
    .map((row) => columns.map((column) => csvCell(row[column])).join(","))
    .join("\r\n")}\r\n`;
}

export function encodeCsvArchive(snapshot: ArchiveSnapshot): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const table of CSV_TABLES) zip.file(`${table}.csv`, toCsv(snapshot[table] ?? []));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
}
