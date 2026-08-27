import type { FlowDisplay, ReviewStatus, SourceKind, TransactionView } from "@/domain/ledger/contracts";

export interface TransactionListFilters {
  from?: string;
  to?: string;
  source?: SourceKind;
  reviewStatus?: ReviewStatus;
  flowDisplay?: FlowDisplay | "uncategorized";
  query?: string;
  page?: number;
  pageSize?: number;
}

const COLLAPSIBLE_FLOW_DISPLAYS = new Set<FlowDisplay>([
  "expense",
  "income",
  "withdrawal",
  "recharge",
  "investment_in",
  "investment_out",
]);

function transactionGroupMatches(item: TransactionView, filters: TransactionListFilters): boolean {
  const members = item.bankCounterpart ? [item, item.bankCounterpart] : [item];
  if (filters.from && !members.some((member) => member.occurredAt.slice(0, 10) >= filters.from!)) return false;
  if (filters.to && !members.some((member) => member.occurredAt.slice(0, 10) <= filters.to!)) return false;
  if (filters.source && !members.some((member) => member.source === filters.source)) return false;
  if (filters.reviewStatus && !members.some((member) => member.reviewStatus === filters.reviewStatus)) return false;
  if (filters.flowDisplay) {
    const displayMatches = filters.flowDisplay === "uncategorized"
      ? members.some((member) => !member.flowDisplay)
      : members.some((member) => member.flowDisplay === filters.flowDisplay);
    if (!displayMatches) return false;
  }
  const query = filters.query?.trim().toLocaleLowerCase();
  if (query && !members.some((member) => [member.counterparty, member.description, member.statementType, member.note]
    .some((value) => value?.toLocaleLowerCase().includes(query)))) return false;
  return true;
}

export function projectTransactions(
  rows: TransactionView[],
  allocations: Array<{ platformId: number; bankId: number }>,
  filters: TransactionListFilters = {},
): {
  items: TransactionView[];
  total: number;
  page: number;
  pageSize: number;
  pairedCount: number;
} {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, filters.pageSize ?? 50));
  const rowById = new Map(rows.map(row => [row.id, row]));
  const counterpartByPlatformId = new Map<number, TransactionView>();
  const hiddenBankIds = new Set<number>();

  for (const allocation of allocations) {
    if (counterpartByPlatformId.has(allocation.platformId)) continue;
    const platform = rowById.get(allocation.platformId);
    const bank = rowById.get(allocation.bankId);
    if (!platform || !bank || (platform.flowDisplay && !COLLAPSIBLE_FLOW_DISPLAYS.has(platform.flowDisplay))) {
      continue;
    }
    counterpartByPlatformId.set(platform.id, bank);
    hiddenBankIds.add(bank.id);
  }

  const logicalRows = rows.flatMap((row): TransactionView[] => {
    if (hiddenBankIds.has(row.id)) return [];
    const bankCounterpart = counterpartByPlatformId.get(row.id);
    return [{ ...row, bankCounterpart }];
  });
  const filtered = logicalRows.filter((item) => transactionGroupMatches(item, filters));
  const total = filtered.length;
  const pairedCount = filtered.filter((item) => item.bankCounterpart).length;
  const items = filtered.slice((page - 1) * pageSize, page * pageSize);
  return { items, total, page, pageSize, pairedCount };
}
