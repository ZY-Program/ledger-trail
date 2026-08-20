import type { StatementAdapter, TabularDocument } from "../types";
import { ccbDebitAdapter, icbcDebitAdapter, icbcUnionPayAdapter, icbcVisaAdapter } from "./banks";
import { alipayAdapter, wechatAdapter } from "./third-party";

export const statementAdapters: readonly StatementAdapter[] = [
  wechatAdapter,
  alipayAdapter,
  ccbDebitAdapter,
  icbcDebitAdapter,
  icbcUnionPayAdapter,
  icbcVisaAdapter,
];

export interface DetectedAdapter {
  adapter: StatementAdapter;
  confidence: number;
  reason: string;
}

export function detectStatementAdapter(document: TabularDocument): DetectedAdapter | undefined {
  const candidates = statementAdapters
    .map((adapter) => ({ adapter, ...adapter.detect(document) }))
    .filter((candidate) => candidate.confidence >= 0.6)
    .sort((left, right) => right.confidence - left.confidence);
  return candidates[0];
}

export { alipayAdapter, ccbDebitAdapter, icbcDebitAdapter, icbcUnionPayAdapter, icbcVisaAdapter, wechatAdapter };
