import type { DatabaseSync } from "node:sqlite";
import type { TransactionView } from "@/domain/ledger/contracts";

const REVIEW_STATUS_SQL = `CASE
  WHEN EXISTS (SELECT 1 FROM ordered_reconciliation_members orm JOIN ordered_reconciliation_groups org ON org.id = orm.group_id WHERE orm.source_transaction_id = st.id AND org.status = 'pending') THEN 'pending'
  WHEN EXISTS (SELECT 1 FROM ordered_reconciliation_members orm JOIN ordered_reconciliation_groups org ON org.id = orm.group_id WHERE orm.source_transaction_id = st.id AND org.status = 'auto_confirmed') THEN 'auto_confirmed'
  WHEN EXISTS (SELECT 1 FROM ordered_reconciliation_members orm JOIN ordered_reconciliation_groups org ON org.id = orm.group_id WHERE orm.source_transaction_id = st.id AND org.status = 'confirmed') THEN 'confirmed'
  WHEN EXISTS (SELECT 1 FROM ordered_reconciliation_members orm JOIN ordered_reconciliation_groups org ON org.id = orm.group_id WHERE orm.source_transaction_id = st.id AND org.status = 'rejected') THEN 'rejected'
  WHEN EXISTS (SELECT 1 FROM ordered_reconciliation_members orm JOIN ordered_reconciliation_groups org ON org.id = orm.group_id WHERE orm.source_transaction_id = st.id AND org.status = 'ignored') THEN 'ignored'
  ELSE 'unmatched'
END`;

export function readTransactionInputs(sqlite: DatabaseSync) {
  const rows = sqlite
    .prepare(
      `SELECT st.id, st.occurred_at AS occurredAt, st.source, a.name AS account,
              st.flow_direction AS flowDirection, st.flow_display AS flowDisplay, st.statement_type AS statementType,
              st.counterparty, st.description, st.amount_minor AS amountMinor, st.currency, st.status,
              ${REVIEW_STATUS_SQL} AS reviewStatus, st.note
       FROM source_transactions st
       JOIN accounts a ON a.id = st.account_id
       ORDER BY st.occurred_at DESC, st.id DESC`,
    )
    .all() as unknown as TransactionView[];
  const allocations = sqlite.prepare(
    `SELECT ora.platform_transaction_id AS platformId, ora.bank_transaction_id AS bankId
     FROM ordered_reconciliation_allocations ora
     JOIN ordered_reconciliation_groups org ON org.id = ora.group_id
     WHERE org.status IN ('auto_confirmed', 'confirmed')
     ORDER BY org.id DESC, ora.id DESC`,
  ).all() as Array<{ platformId: number; bankId: number }>;
  return { rows, allocations };
}
