import type { DatabaseSync } from "node:sqlite";
import type { FlowDisplay } from "@/domain/ledger/contracts";
import { FLOW_DISPLAY_DEFINITIONS } from "@/domain/ledger/flow-display";

export function readFlowDisplays(sqlite: DatabaseSync) {
  const rows = sqlite
    .prepare("SELECT flow_display AS display, COUNT(*) AS count FROM source_transactions GROUP BY flow_display")
    .all() as Array<{ display: FlowDisplay | null; count: number }>;
  const counts = new Map(rows.map((row) => [row.display, Number(row.count)]));

  return {
    items: FLOW_DISPLAY_DEFINITIONS.map((definition) => ({
      ...definition,
      count: counts.get(definition.value) ?? 0,
    })),
    unclassifiedCount: counts.get(null) ?? 0,
  };
}
