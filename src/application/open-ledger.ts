import { readSnapshot } from "@/infrastructure/sqlite";
import { readOpening } from "@/infrastructure/sqlite/opening";

export function readLedgerOpening(databasePath?: string) {
  return readSnapshot(readOpening, { path: databasePath });
}
