import type { DatabaseSync } from "node:sqlite";

import type { FlowDirection, FlowDisplay, SourceKind, TransactionStatus } from "@/domain/ledger/contracts";
import { classifyFlowDisplay } from "@/domain/ledger/flow-display";

interface StoredFlowEvidence {
  id: number;
  source: SourceKind;
  flowDirection: FlowDirection;
  status: TransactionStatus;
  statementType: string;
  counterparty: string;
  description: string;
  paymentMethod?: string | null;
  note?: string | null;
}

interface DisplayedFlowEvidence extends StoredFlowEvidence {
  flowDisplay?: FlowDisplay | null;
}

export function backfillMissingFlowDisplays(sqlite: DatabaseSync): { classified: number; unclassified: number } {
  const rows = sqlite
    .prepare(
      `SELECT id, source, flow_direction AS flowDirection, status, statement_type AS statementType,
              counterparty, description, payment_method AS paymentMethod, note
       FROM source_transactions
       WHERE flow_display IS NULL`,
    )
    .all() as unknown as StoredFlowEvidence[];
  const update = sqlite.prepare("UPDATE source_transactions SET flow_display = ? WHERE id = ?");
  let classified = 0;
  let unclassified = 0;

  for (const row of rows) {
    const display = classifyFlowDisplay(row);
    if (!display) {
      unclassified += 1;
      continue;
    }
    update.run(display, row.id);
    classified += 1;
  }

  return { classified, unclassified };
}

function reclassifyStoredFlowDisplays(sqlite: DatabaseSync): {
  classified: number;
  unclassified: number;
  resetTransfers: number;
} {
  const rows = sqlite
    .prepare(
      `SELECT id, source, flow_direction AS flowDirection, status, statement_type AS statementType,
              counterparty, description, payment_method AS paymentMethod, note,
              flow_display AS flowDisplay
       FROM source_transactions`,
    )
    .all() as unknown as DisplayedFlowEvidence[];
  const update = sqlite.prepare("UPDATE source_transactions SET flow_display = ? WHERE id = ?");
  let classified = 0;
  let unclassified = 0;
  let resetTransfers = 0;

  for (const row of rows) {
    const display = classifyFlowDisplay(row);
    if (row.flowDisplay === "transfer") resetTransfers += 1;
    if (display) classified += 1;
    else unclassified += 1;
    if (display !== (row.flowDisplay ?? undefined)) update.run(display ?? null, row.id);
  }
  return { classified, unclassified, resetTransfers };
}

export function synchronizeFlowDisplays(sqlite: DatabaseSync): {
  classified: number;
  unclassified: number;
  resetTransfers: number;
} {
  return reclassifyStoredFlowDisplays(sqlite);
}
