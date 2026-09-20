import type { FlowDisplay, LedgerStatistics, ReconciliationCoverage, StatisticsResponse } from "@/domain/ledger/contracts";
import { classifyFlowDisplay, flowDisplayLabel } from "@/domain/ledger/flow-display";
import { addMinor } from "@/domain/ledger/money";
import { isEligibleOrderedPlatformFlow, linkedAlipayOriginalIds, type OrderedMatchTransaction } from "@/domain/reconciliation/ordered-matcher";

export type StatisticsFilters = { currency: string; from?: string; to?: string };
export type CoverageTransaction = OrderedMatchTransaction & { matched: number };

export interface StatisticsTransaction extends OrderedMatchTransaction {
  accountName: string;
  flowDisplay?: FlowDisplay | null;
  possibleDuplicate: number;
}

export interface ActiveAllocation {
  platformId: number;
  bankId: number;
  bankAccountName: string;
  reviewKind: "ordered" | "flow_pair" | "investment_pair";
}
export interface StatisticsInput {
  allRows: StatisticsTransaction[];
  allocations: ActiveAllocation[];
  coverageRows: CoverageTransaction[];
  pendingReviewGroupCount: number;
  availableCurrencies: string[];
}

interface CategoryAggregate {
  name: string;
  amountMinor: number;
  count: number;
}

interface TrendAggregate {
  period: string;
  incomeMinor: number;
  expenseMinor: number;
}

interface FlowAggregate {
  source: string;
  target: string;
  valueMinor: number;
  count: number;
}

function inRange(value: string, from?: string, to?: string): boolean {
  const date = value.slice(0, 10);
  return (!from || date >= from) && (!to || date <= to);
}

function trendGranularity(from?: string, to?: string): "day" | "month" {
  if (!from || !to) return "month";
  const start = Date.parse(from + "T00:00:00Z");
  const end = Date.parse(to + "T00:00:00Z");
  return end - start <= 120 * 24 * 60 * 60 * 1000 ? "day" : "month";
}

function periodFor(value: string, granularity: "day" | "month"): string {
  return value.slice(0, granularity === "day" ? 10 : 7);
}

function productAccount(row: StatisticsTransaction): string {
  const text = [row.statementType, row.counterparty, row.description, row.paymentMethod, row.note]
    .filter(Boolean)
    .join(" ");
  if (text.includes("零钱通")) return "零钱通";
  if (text.includes("余额宝")) return "余额宝";
  return "理财账户";
}

function categoryFor(row: StatisticsTransaction, linkedClosedIds: ReadonlySet<number>): FlowDisplay | undefined {
  if (row.flowDisplay) return row.flowDisplay;
  if (row.status === "closed" && linkedClosedIds.has(row.id) && row.flowDirection === "out") return "expense";
  return classifyFlowDisplay(row);
}

function addCategory(
  categories: Map<string, CategoryAggregate>,
  name: string,
  amountMinor: number,
): void {
  const current = categories.get(name) ?? { name, amountMinor: 0, count: 0 };
  current.amountMinor = addMinor(current.amountMinor, amountMinor);
  current.count += 1;
  categories.set(name, current);
}

function addFlow(
  flows: Map<string, FlowAggregate>,
  source: string,
  target: string,
  valueMinor: number,
): void {
  if (!source || !target || source === target || valueMinor <= 0) return;
  const key = source + "\u0000" + target;
  const current = flows.get(key) ?? { source, target, valueMinor: 0, count: 0 };
  current.valueMinor = addMinor(current.valueMinor, valueMinor);
  current.count += 1;
  flows.set(key, current);
}

function buildTransferPairs(
  rows: StatisticsTransaction[],
  categoryById: ReadonlyMap<number, FlowDisplay | undefined>,
): {
  incomingIds: Set<number>;
  targetByOutgoingId: Map<number, StatisticsTransaction>;
} {
  const groups = new Map<string, StatisticsTransaction[]>();
  for (const row of rows) {
    if (categoryById.get(row.id) !== "transfer") continue;
    const key = row.occurredAt.slice(0, 10) + "|" + row.currency + "|" + row.amountMinor;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const incomingIds = new Set<number>();
  const targetByOutgoingId = new Map<number, StatisticsTransaction>();
  for (const group of groups.values()) {
    const outgoing = group.filter((row) => row.flowDirection === "out");
    const incoming = group.filter((row) => row.flowDirection === "in");
    if (outgoing.length !== 1 || incoming.length !== 1) continue;
    if (outgoing[0].accountId === incoming[0].accountId) continue;
    targetByOutgoingId.set(outgoing[0].id, incoming[0]);
    incomingIds.add(incoming[0].id);
  }
  return { incomingIds, targetByOutgoingId };
}

function buildLedgerStatistics(input: StatisticsInput, filters: StatisticsFilters): LedgerStatistics {
  const { allRows, allocations } = input;
  const linkedClosedIds = linkedAlipayOriginalIds(allRows);
  const rangedRows = allRows.filter((row) => (
    inRange(row.occurredAt, filters.from, filters.to)
    && (row.status !== "closed" || linkedClosedIds.has(row.id))
  ));
  const rangedIds = new Set(rangedRows.map((row) => row.id));
  const allocationByPlatformId = new Map(allocations.map((allocation) => [allocation.platformId, allocation]));
  const hiddenBankIds = new Set(
    allocations
      .filter((allocation) => rangedIds.has(allocation.platformId))
      .map((allocation) => allocation.bankId),
  );
  const logicalRows = rangedRows.filter((row) => !hiddenBankIds.has(row.id));
  const categoryById = new Map(
    logicalRows.map((row) => [row.id, categoryFor(row, linkedClosedIds)]),
  );
  const transfers = buildTransferPairs(logicalRows, categoryById);
  const representedRows = logicalRows.filter((row) => !transfers.incomingIds.has(row.id));

  const categories = new Map<string, CategoryAggregate>();
  const trend = new Map<string, TrendAggregate>();
  const flows = new Map<string, FlowAggregate>();
  const granularity = trendGranularity(filters.from, filters.to);
  let incomeMinor = 0;
  let expenseGrossMinor = 0;
  let refundMinor = 0;

  for (const row of representedRows) {
    const category = categoryById.get(row.id);
    const allocation = allocationByPlatformId.get(row.id);
    const effectiveAccount = allocation?.reviewKind === "ordered"
      ? allocation.bankAccountName
      : row.accountName;
    const refundCredit = row.status === "refunded" && row.flowDirection === "in";
    const categoryName = refundCredit ? "退款" : flowDisplayLabel(category);
    addCategory(categories, categoryName, row.amountMinor);

    const period = periodFor(row.occurredAt, granularity);
    if (refundCredit || category === "income" || category === "expense") {
      const item = trend.get(period) ?? { period, incomeMinor: 0, expenseMinor: 0 };
      if (refundCredit) {
        refundMinor = addMinor(refundMinor, row.amountMinor);
        item.expenseMinor = addMinor(item.expenseMinor, -row.amountMinor);
      } else if (category === "income") {
        incomeMinor = addMinor(incomeMinor, row.amountMinor);
        item.incomeMinor = addMinor(item.incomeMinor, row.amountMinor);
      } else if (category === "expense") {
        expenseGrossMinor = addMinor(expenseGrossMinor, row.amountMinor);
        item.expenseMinor = addMinor(item.expenseMinor, row.amountMinor);
      }
      trend.set(period, item);
    }

    if (refundCredit) {
      addFlow(flows, "消费退款", effectiveAccount, row.amountMinor);
      continue;
    }

    if (category === "income") {
      addFlow(flows, "外部收入", effectiveAccount, row.amountMinor);
    } else if (category === "expense") {
      addFlow(flows, effectiveAccount, "消费支出", row.amountMinor);
    } else if (category === "withdrawal") {
      addFlow(flows, row.accountName, allocation?.bankAccountName ?? "银行卡", row.amountMinor);
    } else if (category === "recharge") {
      addFlow(flows, allocation?.bankAccountName ?? "银行卡", row.accountName, row.amountMinor);
    } else if (category === "investment_in") {
      addFlow(flows, allocation?.bankAccountName ?? row.accountName, productAccount(row), row.amountMinor);
    } else if (category === "investment_out") {
      addFlow(flows, productAccount(row), allocation?.bankAccountName ?? row.accountName, row.amountMinor);
    } else if (category === "transfer") {
      const target = transfers.targetByOutgoingId.get(row.id);
      if (target) addFlow(flows, row.accountName, target.accountName, row.amountMinor);
      else if (row.flowDirection === "out") addFlow(flows, row.accountName, "其他账户", row.amountMinor);
      else if (row.flowDirection === "in") addFlow(flows, "其他账户", row.accountName, row.amountMinor);
    } else if (row.flowDirection === "in") {
      addFlow(flows, "其他流入", row.accountName, row.amountMinor);
    } else if (row.flowDirection === "out") {
      addFlow(flows, row.accountName, "其他流出", row.amountMinor);
    }
  }

  const expenseMinor = addMinor(expenseGrossMinor, -refundMinor);
  return {
    currency: filters.currency,
    incomeMinor,
    expenseMinor,
    balanceMinor: addMinor(incomeMinor, -expenseMinor),
    refundMinor,
    transactionCount: representedRows.length,
    trendGranularity: granularity,
    categories: [...categories.values()]
      .filter((item) => item.amountMinor > 0)
      .sort((left, right) => right.amountMinor - left.amountMinor || left.name.localeCompare(right.name, "zh-CN")),
    trend: [...trend.values()].sort((left, right) => left.period.localeCompare(right.period)),
    flows: [...flows.values()]
      .filter((item) => item.valueMinor > 0)
      .sort((left, right) => right.valueMinor - left.valueMinor),
  };
}

function buildReconciliationCoverage(input: StatisticsInput, filters: StatisticsFilters): ReconciliationCoverage {
  const { coverageRows, pendingReviewGroupCount } = input;
  const linkedOriginals = linkedAlipayOriginalIds(coverageRows);
  const eligible = coverageRows.filter((row) => (
    row.currency === filters.currency
    && inRange(row.occurredAt, filters.from, filters.to)
    && isEligibleOrderedPlatformFlow(row, linkedOriginals)
  ));
  const matched = eligible.filter((row) => Boolean(row.matched));
  const unmatched = eligible.filter((row) => !row.matched);
  return {
    currency: filters.currency,
    pendingCount: unmatched.length,
    pendingReviewGroupCount,
    unmatchedMinor: unmatched.reduce((sum, row) => addMinor(sum, row.amountMinor), 0),
    coverage: eligible.length ? matched.length / eligible.length : 0,
    coverageMatchedCount: matched.length,
    coverageEligibleCount: eligible.length,
  };
}

export function projectStatistics(input: StatisticsInput, filters: StatisticsFilters): StatisticsResponse {
  return { ledger: buildLedgerStatistics(input, filters), reconciliation: buildReconciliationCoverage(input, filters), availableCurrencies: input.availableCurrencies };
}
