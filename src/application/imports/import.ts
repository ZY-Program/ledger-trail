import path from "node:path";
import type { UploadLike } from "@/infrastructure/statements/types";
import { getDatabase, readSnapshot, transaction } from "@/infrastructure/sqlite/client";
import { ImportMappingError, isDuplicateFile, readImportBatch, saveImportBatch } from "@/infrastructure/sqlite/imports/batch-store";
import { decodePreview, loadImportState, recordReceipt, savePreview } from "@/infrastructure/sqlite/imports/workflow-store";
import type { CommitImportOptions, ImportCommitOutcome, ImportRecovery } from "@/infrastructure/sqlite/imports/types";
import { publishOriginal } from "@/infrastructure/evidence/originals";
import { runReconciliationInTransaction } from "@/application/reconciliation/run";
import { ServiceError } from "@/application/errors";
import { preparePreview } from "./prepare-preview";

export async function previewImport(files: UploadLike[], options: { databasePath?: string } = {}) {
  const dbOptions = { path: options.databasePath };
  const { sqlite } = getDatabase(dbOptions);
  const prepared = await preparePreview(files, hash => isDuplicateFile(sqlite, hash));
  transaction(db => savePreview(db, prepared), dbOptions);
  return prepared.response;
}

function expired(): ServiceError {
  return new ServiceError("IMPORT_PREVIEW_EXPIRED", "导入预览已过期或不存在，请重新预览", 404);
}

export function recoverImport(previewId: string, databasePath?: string): ImportRecovery {
  const state = loadImportState(getDatabase({ path: databasePath }).sqlite, previewId);
  if (!state) throw expired();
  return state.state === "pending" ? { state: "pending", preview: state.preview.response } : { state: "committed", result: state.result };
}

export function commitImport(previewId: string, options: CommitImportOptions = {}): ImportCommitOutcome {
  const context = getDatabase({ path: options.databasePath });
  const root = path.resolve(options.dataDirectory ?? process.env.LEDGER_DATA_DIRECTORY ??
    (context.path === ":memory:" ? path.join(/* turbopackIgnore: true */ process.cwd(), "data") : path.dirname(context.path)));
  const mappingKey = JSON.stringify(Object.entries(options.accountMappings ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  try {
    return transaction(sqlite => {
      const state = loadImportState(sqlite, previewId);
      if (!state) throw expired();
      if (state.state === "committed") {
        if (state.mappingKey !== mappingKey) throw new ServiceError("IMPORT_ALREADY_COMMITTED", "已按其他账户映射提交该批次", 409);
        return state.result;
      }
      if (!state.preview.response.canCommit) throw new ServiceError("IMPORT_PREVIEW_BLOCKED", "预览包含阻断性错误，无法提交");
      const batch = saveImportBatch(sqlite, decodePreview(state.preview), options.accountMappings, file => publishOriginal(root, file));
      const result = { ...batch, reconciliation: runReconciliationInTransaction(sqlite) };
      recordReceipt(sqlite, previewId, result, mappingKey);
      return result;
    }, { path: context.path });
  } catch (error) {
    if (error instanceof ImportMappingError) throw new ServiceError("IMPORT_ACCOUNT_MAPPING", error.message);
    throw error;
  }
}

export function getImportBatch(id: number, databasePath?: string) {
  return readSnapshot(db => readImportBatch(db, id), { path: databasePath });
}
