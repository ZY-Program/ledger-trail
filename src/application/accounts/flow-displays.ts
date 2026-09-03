import { readSnapshot } from "@/infrastructure/sqlite";
import { readFlowDisplays } from "@/infrastructure/sqlite/accounts/displays";

export function listFlowDisplays(databasePath?: string) {
  return readSnapshot(readFlowDisplays, { path: databasePath });
}
