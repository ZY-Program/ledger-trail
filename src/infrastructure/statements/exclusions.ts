import type {
  ImportExclusion,
  ImportExclusionSummary,
  ParsedTransaction,
} from "@/domain/ledger/contracts";

const ALIPAY_YUEBAO_DAILY_INCOME: ImportExclusion = {
  code: "alipay_yuebao_daily_income",
  label: "余额宝每日收益",
  message: "余额宝每日收益已按导入策略剔除，不生成标准流水",
};

export function importExclusionFor(transaction: ParsedTransaction): ImportExclusion | undefined {
  const isDailyIncome = transaction.source === "alipay"
    && transaction.statementType.trim() === "投资理财"
    && /^余额宝-\d{4}\.\d{2}\.\d{2}-收益发放$/u.test(transaction.description.trim());
  return isDailyIncome ? { ...ALIPAY_YUEBAO_DAILY_INCOME } : undefined;
}

export function summarizeImportExclusions(
  rows: ReadonlyArray<{ exclusion?: ImportExclusion }>,
): ImportExclusionSummary[] {
  const summaries = new Map<string, ImportExclusionSummary>();
  for (const row of rows) {
    if (!row.exclusion) continue;
    const current = summaries.get(row.exclusion.code);
    if (current) current.count += 1;
    else summaries.set(row.exclusion.code, { ...row.exclusion, count: 1 });
  }
  return [...summaries.values()];
}
