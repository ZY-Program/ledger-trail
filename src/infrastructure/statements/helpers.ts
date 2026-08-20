import { createHash } from "node:crypto";

import type { FlowDirection, ParsedTransaction, TransactionStatus } from "@/domain/ledger/contracts";
import { parseMinor } from "@/domain/ledger/money";

import type { TabularDocument, TabularRow } from "./types";

export function cleanCell(value: unknown): string {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/[\t\u00a0\u3000]/g, " ")
    .trim();
}

export function compactCell(value: unknown): string {
  return cleanCell(value).replace(/\s+/g, " ");
}

export function rowText(row: TabularRow): string {
  return row.cells.map(cleanCell).join("|");
}

export function documentText(document: TabularDocument, limit = 30): string {
  return document.rows.slice(0, limit).map(rowText).join("\n");
}

export function findHeader(document: TabularDocument, required: string[]): number {
  return document.rows.findIndex((row) => {
    const cells = row.cells.map(cleanCell);
    return required.every((name) => cells.includes(name));
  });
}

export function buildRaw(header: TabularRow, row: TabularRow): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  header.cells.forEach((name, index) => {
    const base = cleanCell(name) || `列${index + 1}`;
    let key = base;
    let suffix = 2;
    while (key in raw) key = `${base}_${suffix++}`;
    raw[key] = cleanCell(row.cells[index]);
  });
  return raw;
}

export function valueOf(raw: Record<string, unknown>, key: string): string {
  return cleanCell(raw[key]);
}

export function sha256(value: Buffer | string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashRaw(source: string, rowNumber: number, raw: Record<string, unknown>): string {
  return sha256(`${source}\0${rowNumber}\0${JSON.stringify(raw)}`);
}

export function moneyMinor(value: unknown): number {
  const cleaned = cleanCell(value)
    .replace(/[,，]/g, "")
    .replace(/[¥￥$€£]/g, "")
    .replace(/人民币(?:元)?|CNY|RMB/gi, "")
    .trim();
  if (!cleaned || cleaned === "-" || cleaned === "/") return 0;
  return Math.abs(parseMinor(cleaned));
}

export function signedMinor(value: unknown): number {
  const cleaned = cleanCell(value)
    .replace(/[,，]/g, "")
    .replace(/[¥￥$€£]/g, "")
    .replace(/人民币(?:元)?|CNY|RMB/gi, "")
    .trim();
  if (!cleaned || cleaned === "-" || cleaned === "/") return 0;
  const sign = cleaned.startsWith("-") ? -1 : 1;
  return sign * moneyMinor(cleaned);
}

export function normalizeDate(value: unknown): string | undefined {
  const input = compactCell(value).replace(/[./]/g, "-");
  if (!input || input === "-") return undefined;

  let match = input.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}T00:00:00`;

  match = input.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return undefined;
  const month = match[2].padStart(2, "0");
  const day = match[3].padStart(2, "0");
  const hour = (match[4] ?? "0").padStart(2, "0");
  const minute = match[5] ?? "00";
  const second = match[6] ?? "00";
  return `${match[1]}-${month}-${day}T${hour}:${minute}:${second}`;
}

export function mapCurrency(value: unknown): string {
  const input = cleanCell(value).toUpperCase();
  if (!input || /人民币|CNY|RMB/.test(input)) return "CNY";
  if (/美元|USD/.test(input)) return "USD";
  if (/欧元|EUR/.test(input)) return "EUR";
  if (/港币|港元|HKD/.test(input)) return "HKD";
  if (/日元|JPY/.test(input)) return "JPY";
  return input.replace(/[^A-Z]/g, "").slice(0, 3) || "CNY";
}

export function directionFromLabel(value: unknown): FlowDirection {
  const label = cleanCell(value);
  if (/收入|转入|入账/.test(label)) return "in";
  if (/支出|转出/.test(label)) return "out";
  return "neutral";
}

export function statusFromLabel(value: unknown): TransactionStatus {
  const label = cleanCell(value);
  if (/退款成功|已退款|全额退款/.test(label)) return "refunded";
  if (/关闭|撤销|取消/.test(label)) return "closed";
  if (/失败|未成功/.test(label)) return "failed";
  if (/处理中|等待|待支付|进行中/.test(label)) return "pending";
  return "settled";
}

export function semanticFingerprint(transaction: Omit<ParsedTransaction, "rowHash">): string {
  const normalized = [
    transaction.source,
    transaction.sourceLabel,
    transaction.accountHint ?? "",
    transaction.externalId ?? "",
    transaction.merchantOrderId ?? "",
    transaction.occurredAt,
    transaction.postedAt ?? "",
    transaction.flowDirection,
    transaction.status,
    transaction.statementType,
    transaction.counterparty,
    transaction.description,
    transaction.amountMinor,
    transaction.currency,
    transaction.paymentMethod ?? "",
    transaction.note ?? "",
  ].map((value) => compactCell(value).toLowerCase()).join(String.fromCharCode(0));
  return sha256(normalized);
}

export function sourceIdentity(transaction: ParsedTransaction): string | undefined {
  if (!transaction.externalId || !["wechat", "alipay"].includes(transaction.source)) return undefined;
  return sha256(`${transaction.source}\0${transaction.accountHint ?? ""}\0${transaction.externalId}`);
}

export function extractBracketValue(text: string, label: string): string | undefined {
  const match = text.match(new RegExp(`${label}[:：]\\s*[\\[【]?([^\\]】,\\r\\n]+)`));
  return match?.[1]?.trim();
}

export function maskAccount(label: string, value: string): string {
  const compact = cleanCell(value).replace(/\s+/g, "");
  const lastFour = compact.match(/(\d{4})\D*$/)?.[1];
  return lastFour ? `${label}(${lastFour})` : `${label}(${compact})`;
}

export function requireHeader(document: TabularDocument, required: string[], label: string): number {
  const index = findHeader(document, required);
  if (index < 0) throw new Error(`${label}缺少必要表头：${required.join("、")}`);
  return index;
}
