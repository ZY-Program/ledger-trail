import { randomUUID } from "node:crypto";
import type { ImportPreviewFile } from "@/domain/ledger/contracts";
import { addMinor } from "@/domain/ledger/money";
import { hashBytes } from "@/infrastructure/evidence/originals";
import { detectStatementAdapter } from "@/infrastructure/statements/adapters";
import { summarizeImportExclusions } from "@/infrastructure/statements/exclusions";
import { readTabularFile, toImportFileInput } from "@/infrastructure/statements/reader";
import type { AdapterParseResult, UploadLike } from "@/infrastructure/statements/types";
import type { CachedImportPreview, CachedPreviewFile } from "@/infrastructure/sqlite/imports/types";
import { ServiceError } from "@/application/errors";

function totalsFor(parsed: AdapterParseResult): ImportPreviewFile["totals"] {
  const totals: ImportPreviewFile["totals"] = {};
  for (const item of parsed.transactions) {
    const total = (totals[item.currency] ??= { incomeMinor: 0, expenseMinor: 0 });
    if (item.flowDirection === "in") total.incomeMinor = addMinor(total.incomeMinor, item.amountMinor);
    if (item.flowDirection === "out") total.expenseMinor = addMinor(total.expenseMinor, item.amountMinor);
  }
  return totals;
}

function dateRange(parsed: AdapterParseResult): { dateFrom?: string; dateTo?: string } {
  const dates = parsed.rows
    .flatMap((row) => {
      const item = row.transaction ?? row.excludedTransaction;
      return item ? [item.occurredAt.slice(0, 10)] : [];
    })
    .sort();
  return { dateFrom: dates[0], dateTo: dates.at(-1) };
}

export async function preparePreview(files: UploadLike[], duplicate: (fileHash: string) => boolean): Promise<CachedImportPreview> {
  if (!files.length) throw new ServiceError("FILES_REQUIRED", "请至少选择一个账单文件");

  const previewId = randomUUID();
  const cachedFiles: CachedPreviewFile[] = [];
  const responseFiles: ImportPreviewFile[] = [];

  for (const upload of files) {
    const input = await toImportFileInput(upload);
    const token = randomUUID();
    let name = input.name;
    let bytes: Buffer<ArrayBufferLike> = Buffer.alloc(0);

    try {
      const read = await readTabularFile(input);
      name = read.document.fileName;
      bytes = read.bytes;
      const fileHash = hashBytes(bytes);
      const cached: CachedPreviewFile = {
        token,
        name,
        size: input.size ?? bytes.byteLength,
        hash: fileHash,
        bytes,
      };
      cachedFiles.push(cached);

      const detected = detectStatementAdapter(read.document);
      if (!detected) {
        responseFiles.push({
          token,
          fileName: name,
          fileSize: cached.size,
          fileHash,
          validRows: 0,
          rejectedRows: 0,
          excludedRows: 0,
          exclusions: [],
          duplicateFile: duplicate(fileHash),
          totals: {},
          issues: [{ severity: "error", message: "无法识别账单来源或关键表头" }],
          sample: [],
        });
        continue;
      }

      const parsed = detected.adapter.parse(read.document);
      cached.parsed = parsed;
      const range = dateRange(parsed);
      const exclusions = summarizeImportExclusions(parsed.rows);
      if (!parsed.transactions.length && !exclusions.length) parsed.issues.push({ severity: "error", message: "账单中没有可导入的交易记录" });

      responseFiles.push({
        token,
        fileName: name,
        fileSize: cached.size,
        fileHash,
        source: parsed.source,
        sourceLabel: parsed.sourceLabel,
        accountHint: parsed.accountHint,
        ...range,
        validRows: parsed.transactions.length,
        rejectedRows: parsed.rows.filter((row) => !row.transaction && !row.exclusion).length,
        excludedRows: exclusions.reduce((sum, exclusion) => sum + exclusion.count, 0),
        exclusions,
        duplicateFile: duplicate(fileHash),
        totals: totalsFor(parsed),
        issues: parsed.issues,
        sample: parsed.transactions.slice(0, 8),
      });
    } catch (error) {
      const fileHash = bytes.length ? hashBytes(bytes) : hashBytes(Buffer.from(name));
      responseFiles.push({
        token,
        fileName: name,
        fileSize: input.size ?? bytes.byteLength,
        fileHash,
        validRows: 0,
        rejectedRows: 0,
        excludedRows: 0,
        exclusions: [],
        duplicateFile: bytes.length ? duplicate(fileHash) : false,
        totals: {},
        issues: [{ severity: "error", message: error instanceof Error ? error.message : "读取账单失败" }],
        sample: [],
      });
    }
  }

  const canCommit = responseFiles.every(
    (file) =>
      Boolean(file.source && file.accountHint) &&
      file.validRows + file.excludedRows > 0 &&
      !file.issues.some((issue) => issue.severity === "error" && issue.rowNumber === undefined),
  );
  const response = { previewId, files: responseFiles, canCommit };
  return { id: previewId, createdAt: Date.now(), response, files: cachedFiles };
}
