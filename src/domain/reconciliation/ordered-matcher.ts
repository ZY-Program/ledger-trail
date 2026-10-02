import type { FlowDirection, ReviewStatus, SourceKind, TransactionStatus } from "@/domain/ledger/contracts";
import { addMinor } from "@/domain/ledger/money";
import { bankCardPaymentEvidence, type BankCardReference, type BankInstitution } from "./payment-method";

const BANK_SOURCES = new Set<SourceKind>([
  "ccb_debit",
  "icbc_debit",
  "icbc_credit_unionpay",
  "icbc_credit_visa",
]);

export type PlatformSource = Extract<SourceKind, "wechat" | "alipay">;
export type StatementOrientation = "ascending" | "descending";
export type OrderedGroupStatus = "pending" | "auto_confirmed";
export type OrderedGroupIssueCode =
  | "ambiguous_funding"
  | "ambiguous_bank_account"
  | "missing_bank_record"
  | "bank_only_record"
  | "order_conflict"
  | "sequence_mismatch"
  | "source_changed";

export interface OrderedMatchTransaction {
  id: number;
  importFileId: number;
  rowNumber: number;
  accountId: number;
  source: SourceKind;
  externalId?: string | null;
  merchantOrderId?: string | null;
  occurredAt: string;
  flowDirection: FlowDirection;
  status: TransactionStatus;
  statementType: string;
  counterparty: string;
  description: string;
  amountMinor: number;
  currency: string;
  paymentMethod?: string | null;
  accountHint?: string | null;
  note?: string | null;
  reviewStatus: ReviewStatus;
}

export interface OrderedMatchAccount {
  id: number;
  source?: SourceKind | null;
  accountHint?: string | null;
}

export interface OrderedMatchImportFile {
  id: number;
  accountId: number;
  source: SourceKind;
  dateFrom?: string | null;
  dateTo?: string | null;
}

export interface OrderedAllocationDraft {
  platformTransactionId: number;
  bankTransactionId: number;
  allocatedMinor: number;
  platformSequence: number;
  bankSequence: number;
}

export interface OrderedMatchGroupDraft {
  groupKey: string;
  bankAccountId?: number;
  platformSource?: PlatformSource;
  date: string;
  currency: string;
  status: OrderedGroupStatus;
  issueCode?: OrderedGroupIssueCode;
  issueMessage?: string;
  failurePlatformSequence?: number;
  failureBankSequence?: number;
  platformTransactionIds: number[];
  bankTransactionIds: number[];
  allocations: OrderedAllocationDraft[];
  orientation?: StatementOrientation;
  evidence: {
    platformChargeCount: number;
    platformEvidenceCount: number;
    bankRecordCount: number;
    matchedChargeCount: number;
    platformAmounts: number[];
    bankAmounts: number[];
  };
}

export interface OrderedMatchInput {
  transactions: OrderedMatchTransaction[];
  accounts: OrderedMatchAccount[];
  importFiles: OrderedMatchImportFile[];
}

interface PreparedPlatformRow {
  transaction: OrderedMatchTransaction;
  card: BankCardReference;
  bankAccountId: number;
  platformSource: PlatformSource;
}

interface PlatformCharge {
  key: string;
  occurredAt: string;
  direction: Extract<FlowDirection, "in" | "out">;
  platformAccountId: number;
  members: PreparedPlatformRow[];
  amountMinor: number;
}

function dateOnly(value: string): string {
  return value.slice(0, 10);
}

function sourceInstitution(source?: SourceKind | null): BankInstitution | undefined {
  if (source === "ccb_debit") return "ccb";
  if (source?.startsWith("icbc_")) return "icbc";
  return undefined;
}

function lastFour(value?: string | null): string | undefined {
  return value?.match(/(\d{4})\D*$/)?.[1];
}

function cardKey(card: BankCardReference): string {
  return `${card.institution}:${card.last4}`;
}

function accountCardKey(account: OrderedMatchAccount): string | undefined {
  const institution = sourceInstitution(account.source);
  const tail = lastFour(account.accountHint);
  return institution && tail ? `${institution}:${tail}` : undefined;
}

function isOpenForMatching(status?: ReviewStatus): boolean {
  return !status || status === "unmatched" || status === "pending" || status === "auto_confirmed";
}

function isPlatformSource(source: SourceKind): source is PlatformSource {
  return source === "wechat" || source === "alipay";
}

function isPlatformFlowShape(
  transaction: Pick<OrderedMatchTransaction, "source" | "flowDirection" | "status">,
): boolean {
  if (!isPlatformSource(transaction.source)) return false;
  if (transaction.source === "wechat") {
    if (transaction.flowDirection === "out") return transaction.status === "settled" || transaction.status === "refunded";
    return transaction.flowDirection === "in" && transaction.status === "refunded";
  }
  if (transaction.flowDirection === "in") return transaction.status === "refunded";
  if (transaction.flowDirection !== "out") return false;
  return transaction.status === "settled";
}

export function isEligibleOrderedPlatformFlow(
  transaction: OrderedMatchTransaction,
  linkedAlipayOriginals: ReadonlySet<number>,
): boolean {
  if (transaction.amountMinor <= 0 || !isPlatformSource(transaction.source)) return false;
  const linkedClosed =
    transaction.source === "alipay" &&
    transaction.status === "closed" &&
    linkedAlipayOriginals.has(transaction.id);
  if (!(isPlatformFlowShape(transaction) || linkedClosed)) return false;
  return bankCardPaymentEvidence(transaction.paymentMethod).cards.length > 0;
}

function refundLinksOriginal(refund: OrderedMatchTransaction, original: OrderedMatchTransaction): boolean {
  if (
    refund.source !== "alipay" ||
    original.source !== "alipay" ||
    refund.accountId !== original.accountId ||
    refund.currency !== original.currency ||
    original.flowDirection !== "out" ||
    original.occurredAt > refund.occurredAt
  ) {
    return false;
  }
  if (refund.externalId && original.externalId && refund.externalId.startsWith(`${original.externalId}_`)) return true;
  return Boolean(refund.merchantOrderId && original.merchantOrderId && refund.merchantOrderId === original.merchantOrderId);
}

export function linkedAlipayOriginalIds(transactions: OrderedMatchTransaction[]): Set<number> {
  const originals = transactions.filter((transaction) => transaction.source === "alipay" && transaction.flowDirection === "out");
  const linked = new Set<number>();
  for (const refund of transactions) {
    if (refund.source !== "alipay" || refund.flowDirection !== "in" || refund.status !== "refunded") continue;
    const candidates = originals.filter((original) => refundLinksOriginal(refund, original));
    if (candidates.length === 1) linked.add(candidates[0].id);
  }
  return linked;
}

function hasCoverage(files: OrderedMatchImportFile[], accountId: number, date: string): boolean {
  return files.some((file) => file.accountId === accountId && (!file.dateFrom || file.dateFrom <= date) && (!file.dateTo || file.dateTo >= date));
}

function hasPlatformCoverage(files: OrderedMatchImportFile[], source: PlatformSource, date: string): boolean {
  return files.some((file) => file.source === source && (!file.dateFrom || file.dateFrom <= date) && (!file.dateTo || file.dateTo >= date));
}

function flowNarrative(transaction: Pick<OrderedMatchTransaction, "statementType" | "counterparty" | "description" | "note">): string {
  return `${transaction.statementType} ${transaction.counterparty} ${transaction.description} ${transaction.note ?? ""}`;
}

export function bankPaymentChannel(
  transaction: Pick<OrderedMatchTransaction, "source" | "flowDirection" | "statementType" | "counterparty" | "description" | "note">,
): PlatformSource | undefined {
  if (!BANK_SOURCES.has(transaction.source)) return undefined;
  const narrative = flowNarrative(transaction);
  if (transaction.source === "ccb_debit" && transaction.flowDirection === "out") {
    if (transaction.description.includes("财付通-微信支付-")) return "wechat";
    return /支付宝/.test(narrative) ? "alipay" : undefined;
  }
  if (/支付宝/.test(narrative)) return "alipay";
  return /财付通|微信/.test(narrative) ? "wechat" : undefined;
}

export function isBankQueueFlow(
  transaction: Pick<
    OrderedMatchTransaction,
    | "source"
    | "flowDirection"
    | "status"
    | "amountMinor"
    | "statementType"
    | "counterparty"
    | "description"
    | "note"
  > & { reviewStatus?: ReviewStatus },
  platformSource: PlatformSource,
): boolean {
  if (!BANK_SOURCES.has(transaction.source) || transaction.status !== "settled" || transaction.amountMinor <= 0) return false;
  if (!isOpenForMatching(transaction.reviewStatus) || bankPaymentChannel(transaction) !== platformSource) return false;
  if (transaction.flowDirection === "in") return /退款|退货/.test(transaction.statementType);
  if (transaction.flowDirection !== "out") return false;
  const narrative = flowNarrative(transaction);
  return platformSource === "wechat"
    ? !/微信零钱充值账户|零钱通/.test(narrative)
    : !/浙江网商银行/.test(narrative);
}

function fallbackOrientation(source: SourceKind): StatementOrientation {
  return source === "ccb_debit" ? "ascending" : "descending";
}

export function inferStatementOrientation(rows: OrderedMatchTransaction[], source: SourceKind): StatementOrientation {
  const ordered = [...rows].sort((left, right) => left.importFileId - right.importFileId || left.rowNumber - right.rowNumber);
  let ascending = 0;
  let descending = 0;
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index - 1].importFileId !== ordered[index].importFileId) continue;
    const previous = dateOnly(ordered[index - 1].occurredAt);
    const current = dateOnly(ordered[index].occurredAt);
    if (current > previous) ascending += 1;
    if (current < previous) descending += 1;
  }
  if (ascending && !descending) return "ascending";
  if (descending && !ascending) return "descending";
  return fallbackOrientation(source);
}

function makeCharges(rows: PreparedPlatformRow[]): PlatformCharge[] {
  const groups = new Map<string, PlatformCharge>();
  for (const row of rows) {
    const transaction = row.transaction;
    const key = transaction.source === "alipay"
      ? [transaction.source, transaction.accountId, row.bankAccountId, transaction.occurredAt, transaction.flowDirection, transaction.currency].join("|")
      : `${transaction.source}|${transaction.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.members.push(row);
      existing.amountMinor = addMinor(existing.amountMinor, transaction.amountMinor);
    } else {
      groups.set(key, {
        key,
        occurredAt: transaction.occurredAt,
        direction: transaction.flowDirection as Extract<FlowDirection, "in" | "out">,
        platformAccountId: transaction.accountId,
        members: [row],
        amountMinor: transaction.amountMinor,
      });
    }
  }
  return [...groups.values()];
}

function signedAmount(direction: Extract<FlowDirection, "in" | "out">, amountMinor: number): number {
  return direction === "in" ? amountMinor : -amountMinor;
}

function signedTransactionAmount(transaction: OrderedMatchTransaction): number {
  return transaction.flowDirection === "in" ? transaction.amountMinor : -transaction.amountMinor;
}

function allocateCharge(charge: PlatformCharge, bank: OrderedMatchTransaction, platformSequence: number, bankSequence: number): OrderedAllocationDraft[] {
  return charge.members.map((member) => ({
    platformTransactionId: member.transaction.id,
    bankTransactionId: bank.id,
    allocatedMinor: member.transaction.amountMinor,
    platformSequence,
    bankSequence,
  }));
}

function multisetDelta(platformAmounts: number[], bankAmounts: number[]): { platformOnly: number; bankOnly: number } {
  const counts = new Map<number, number>();
  for (const amount of platformAmounts) counts.set(amount, (counts.get(amount) ?? 0) + 1);
  for (const amount of bankAmounts) counts.set(amount, (counts.get(amount) ?? 0) - 1);
  let platformOnly = 0;
  let bankOnly = 0;
  for (const count of counts.values()) {
    if (count > 0) platformOnly += count;
    if (count < 0) bankOnly -= count;
  }
  return { platformOnly, bankOnly };
}

function issueForMismatch(platformAmounts: number[], bankAmounts: number[]): OrderedGroupIssueCode {
  const delta = multisetDelta(platformAmounts, bankAmounts);
  if (!delta.platformOnly && !delta.bankOnly) return "order_conflict";
  if (!delta.platformOnly && delta.bankOnly) return "bank_only_record";
  if (delta.platformOnly && !delta.bankOnly) return "missing_bank_record";
  return "sequence_mismatch";
}

function issueMessage(code: OrderedGroupIssueCode): string {
  return {
    ambiguous_funding: "支付方式包含多张卡或无法分离的余额出资。",
    ambiguous_bank_account: "存在多个机构和尾号相同的银行账户。",
    missing_bank_record: "平台流水多于银行通道流水，完整日序列无法对应。",
    bank_only_record: "银行通道存在平台账单中没有的流水，可能来自其他平台账户。",
    order_conflict: "两侧有符号金额集合相同，但原始账单顺序不同。",
    sequence_mismatch: "两侧日序列同时存在缺失或不同金额。",
    source_changed: "来源流水已更新，需要重新复核。",
  }[code];
}

function buildGroupDraft(
  bankAccountId: number,
  platformSource: PlatformSource,
  date: string,
  currency: string,
  platformRows: PreparedPlatformRow[],
  bankRows: OrderedMatchTransaction[],
  orientation: StatementOrientation,
): OrderedMatchGroupDraft {
  const direction = orientation === "ascending" ? 1 : -1;
  const charges = makeCharges(platformRows).sort((left, right) => {
    const time = direction * left.occurredAt.localeCompare(right.occurredAt);
    return time || left.platformAccountId - right.platformAccountId || left.key.localeCompare(right.key);
  });
  const banks = [...bankRows].sort((left, right) => left.importFileId - right.importFileId || left.rowNumber - right.rowNumber);
  const platformAmounts = charges.map((charge) => signedAmount(charge.direction, charge.amountMinor));
  const bankAmounts = banks.map(signedTransactionAmount);
  const limit = Math.min(charges.length, banks.length);
  let matchedChargeCount = 0;
  while (matchedChargeCount < limit && platformAmounts[matchedChargeCount] === bankAmounts[matchedChargeCount]) {
    matchedChargeCount += 1;
  }
  const sameSequence = charges.length === banks.length && matchedChargeCount === charges.length;
  const tiedAcrossAccounts = charges.some((charge, index) => {
    const next = charges[index + 1];
    return next && charge.occurredAt === next.occurredAt && charge.platformAccountId !== next.platformAccountId;
  });
  const complete = sameSequence && !tiedAcrossAccounts;
  const allocationCount = complete ? charges.length : matchedChargeCount;
  const allocations = charges.slice(0, allocationCount).flatMap((charge, index) => allocateCharge(charge, banks[index], index, index));
  const issueCode = complete ? undefined : tiedAcrossAccounts ? "order_conflict" : issueForMismatch(platformAmounts, bankAmounts);
  const failureSequence = complete ? undefined : tiedAcrossAccounts
    ? charges.findIndex((charge, index) => {
        const next = charges[index + 1];
        return Boolean(next && charge.occurredAt === next.occurredAt && charge.platformAccountId !== next.platformAccountId);
      })
    : matchedChargeCount;

  return {
    groupKey: `ordered:${bankAccountId}:${platformSource}:${date}:${currency}`,
    bankAccountId,
    platformSource,
    date,
    currency,
    status: complete ? "auto_confirmed" : "pending",
    issueCode,
    issueMessage: issueCode ? issueMessage(issueCode) : undefined,
    failurePlatformSequence: failureSequence,
    failureBankSequence: failureSequence,
    platformTransactionIds: charges.flatMap((charge) => charge.members.map((member) => member.transaction.id)),
    bankTransactionIds: banks.map((bank) => bank.id),
    allocations,
    orientation,
    evidence: {
      platformChargeCount: charges.length,
      platformEvidenceCount: platformRows.length,
      bankRecordCount: banks.length,
      matchedChargeCount,
      platformAmounts,
      bankAmounts,
    },
  };
}

function manualDraft(
  transaction: OrderedMatchTransaction,
  code: Extract<OrderedGroupIssueCode, "ambiguous_funding" | "ambiguous_bank_account">,
): OrderedMatchGroupDraft {
  return {
    groupKey: `${code}:${transaction.id}`,
    platformSource: transaction.source as PlatformSource,
    date: dateOnly(transaction.occurredAt),
    currency: transaction.currency,
    status: "pending",
    issueCode: code,
    issueMessage: issueMessage(code),
    platformTransactionIds: [transaction.id],
    bankTransactionIds: [],
    allocations: [],
    evidence: {
      platformChargeCount: 1,
      platformEvidenceCount: 1,
      bankRecordCount: 0,
      matchedChargeCount: 0,
      platformAmounts: [transaction.flowDirection === "in" ? transaction.amountMinor : -transaction.amountMinor],
      bankAmounts: [],
    },
  };
}

export function buildOrderedMatchGroups(input: OrderedMatchInput): OrderedMatchGroupDraft[] {
  const bankAccountsByCard = new Map<string, OrderedMatchAccount[]>();
  const bankAccountsById = new Map<number, OrderedMatchAccount>();
  for (const account of input.accounts) {
    const key = accountCardKey(account);
    if (!key) continue;
    bankAccountsByCard.set(key, [...(bankAccountsByCard.get(key) ?? []), account]);
    bankAccountsById.set(account.id, account);
  }

  const linkedOriginals = linkedAlipayOriginalIds(input.transactions);
  const platformGroups = new Map<string, PreparedPlatformRow[]>();
  const bankGroups = new Map<string, OrderedMatchTransaction[]>();
  const manual: OrderedMatchGroupDraft[] = [];

  for (const transaction of input.transactions) {
    if (!isOpenForMatching(transaction.reviewStatus) || !isEligibleOrderedPlatformFlow(transaction, linkedOriginals)) continue;
    const evidence = bankCardPaymentEvidence(transaction.paymentMethod);
    if (!evidence.cards.length) continue;
    if (!evidence.isSingleCard) {
      manual.push(manualDraft(transaction, "ambiguous_funding"));
      continue;
    }
    const card = evidence.cards[0];
    const candidates = bankAccountsByCard.get(cardKey(card)) ?? [];
    if (!candidates.length) continue;
    if (candidates.length > 1) {
      manual.push(manualDraft(transaction, "ambiguous_bank_account"));
      continue;
    }
    const bankAccountId = candidates[0].id;
    const date = dateOnly(transaction.occurredAt);
    if (!hasCoverage(input.importFiles, bankAccountId, date)) continue;
    const platformSource = transaction.source as PlatformSource;
    const key = `${bankAccountId}|${platformSource}|${date}|${transaction.currency}`;
    const row = { transaction, card, bankAccountId, platformSource } satisfies PreparedPlatformRow;
    platformGroups.set(key, [...(platformGroups.get(key) ?? []), row]);
  }

  for (const transaction of input.transactions) {
    const account = bankAccountsById.get(transaction.accountId);
    if (!account || !BANK_SOURCES.has(transaction.source)) continue;
    const platformSource = bankPaymentChannel(transaction);
    if (!platformSource || !isBankQueueFlow(transaction, platformSource)) continue;
    const date = dateOnly(transaction.occurredAt);
    if (!hasPlatformCoverage(input.importFiles, platformSource, date)) continue;
    const key = `${transaction.accountId}|${platformSource}|${date}|${transaction.currency}`;
    bankGroups.set(key, [...(bankGroups.get(key) ?? []), transaction]);
  }

  // Bank-only days remain imported as source evidence without creating review work.
  const groupKeys = new Set(platformGroups.keys());
  const drafts = [...groupKeys].map((key) => {
    const [bankAccountText, platformSource, date, currency] = key.split("|") as [string, PlatformSource, string, string];
    const bankAccountId = Number(bankAccountText);
    const bankRows = bankGroups.get(key) ?? [];
    const account = bankAccountsById.get(bankAccountId);
    const orientationRows = input.transactions.filter(
      (transaction) => transaction.accountId === bankAccountId && BANK_SOURCES.has(transaction.source),
    );
    const source = account?.source ?? bankRows[0]?.source ?? "ccb_debit";
    const orientation = inferStatementOrientation(orientationRows, source);
    return buildGroupDraft(bankAccountId, platformSource, date, currency, platformGroups.get(key) ?? [], bankRows, orientation);
  });

  return [...drafts, ...manual].sort((left, right) => left.date.localeCompare(right.date) || left.groupKey.localeCompare(right.groupKey));
}
