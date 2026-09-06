import { ServiceError } from "@/application/errors";
import { transaction } from "@/infrastructure/sqlite";
import { clearLedgerRows } from "@/infrastructure/sqlite/accounts/reset";

export function resetAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "development" && env.LEDGER_ALLOW_RESET === "1";
}

export function resetLedgerDatabase(databasePath?: string) {
  if (!resetAllowed()) throw new ServiceError("RESET_DISABLED", "清空仅可在显式启用的本地开发模式使用", 403);
  return transaction(clearLedgerRows, { path: databasePath });
}
