import type { DatabaseSync } from "node:sqlite";
import type { ActiveAllocation, CoverageTransaction, StatisticsFilters, StatisticsInput, StatisticsTransaction } from "@/domain/ledger/statistics-projection";

export function readStatisticsInput(sqlite: DatabaseSync, filters: StatisticsFilters): StatisticsInput {
  const allRows = sqlite
    .prepare(
      "SELECT st.id, st.import_file_id AS importFileId, " +
      "COALESCE(rr.row_number, st.id) AS rowNumber, st.account_id AS accountId, " +
      "a.name AS accountName, st.source, st.external_id AS externalId, " +
      "st.merchant_order_id AS merchantOrderId, st.occurred_at AS occurredAt, " +
      "st.flow_direction AS flowDirection, st.status, st.statement_type AS statementType, st.counterparty, st.description, " +
      "st.amount_minor AS amountMinor, st.currency, st.payment_method AS paymentMethod, " +
      "st.account_hint AS accountHint, st.note, st.flow_display AS flowDisplay, " +
      "st.possible_duplicate AS possibleDuplicate " +
      "FROM source_transactions st " +
      "JOIN accounts a ON a.id = st.account_id " +
      "LEFT JOIN raw_rows rr ON rr.id = st.primary_raw_row_id " +
      "WHERE st.currency = ? AND st.amount_minor > 0 AND st.possible_duplicate = 0 " +
      "AND st.status IN ('settled', 'refunded', 'closed') " +
      "ORDER BY st.occurred_at, st.id",
    )
    .all(filters.currency) as unknown as StatisticsTransaction[];
  const allocations = sqlite
    .prepare(
      "SELECT ora.platform_transaction_id AS platformId, " +
      "ora.bank_transaction_id AS bankId, bank_account.name AS bankAccountName, " +
      "org.review_kind AS reviewKind " +
      "FROM ordered_reconciliation_allocations ora " +
      "JOIN ordered_reconciliation_groups org ON org.id = ora.group_id " +
      "JOIN source_transactions bank ON bank.id = ora.bank_transaction_id " +
      "JOIN accounts bank_account ON bank_account.id = bank.account_id " +
      "WHERE org.status IN ('auto_confirmed', 'confirmed')",
    )
    .all() as unknown as ActiveAllocation[];
  const coverageRows = sqlite
    .prepare(
      "SELECT st.id, st.import_file_id AS importFileId, " +
      "COALESCE(rr.row_number, st.id) AS rowNumber, st.account_id AS accountId, st.source, " +
      "st.external_id AS externalId, st.merchant_order_id AS merchantOrderId, " +
      "st.occurred_at AS occurredAt, st.flow_direction AS flowDirection, st.status, st.statement_type AS statementType, " +
      "st.counterparty, st.description, st.amount_minor AS amountMinor, st.currency, " +
      "st.payment_method AS paymentMethod, st.account_hint AS accountHint, st.note, " +
      "'unmatched' AS reviewStatus, " +
      "EXISTS (" +
      "SELECT 1 FROM ordered_reconciliation_members orm " +
      "JOIN ordered_reconciliation_groups org ON org.id = orm.group_id " +
      "WHERE orm.source_transaction_id = st.id AND org.review_kind = 'ordered' " +
      "AND orm.role = 'platform' AND org.status IN ('auto_confirmed', 'confirmed')" +
      ") AS matched " +
      "FROM source_transactions st " +
      "LEFT JOIN raw_rows rr ON rr.id = st.primary_raw_row_id " +
      "WHERE st.source IN ('wechat', 'alipay') AND st.amount_minor > 0 " +
      "AND st.possible_duplicate = 0",
    )
    .all() as unknown as CoverageTransaction[];
  const pendingConditions = [
    "org.status = 'pending'",
    "org.currency = ?",
    "EXISTS (SELECT 1 FROM ordered_reconciliation_members orm WHERE orm.group_id = org.id AND orm.role = 'platform')",
  ];
  const pendingParams: string[] = [filters.currency];
  if (filters.from) {
    pendingConditions.push("org.occurred_date >= ?");
    pendingParams.push(filters.from);
  }
  if (filters.to) {
    pendingConditions.push("org.occurred_date <= ?");
    pendingParams.push(filters.to);
  }
  const pendingReviewGroupCount = Number(
    (sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM ordered_reconciliation_groups org WHERE " +
        pendingConditions.join(" AND "),
      )
      .get(...pendingParams) as { count: number }).count,
  );
  const availableCurrencies = (
    sqlite
      .prepare("SELECT DISTINCT currency FROM source_transactions WHERE currency <> '' ORDER BY currency")
      .all() as Array<{ currency: string }>
  ).map((row) => row.currency);
  return { allRows, allocations, coverageRows, pendingReviewGroupCount, availableCurrencies };
}
