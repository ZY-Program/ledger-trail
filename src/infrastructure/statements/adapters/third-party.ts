import type { FlowDirection, ParsedTransaction } from "@/domain/ledger/contracts";

import {
  buildRaw,
  cleanCell,
  directionFromLabel,
  documentText,
  hashRaw,
  moneyMinor,
  normalizeDate,
  requireHeader,
  statusFromLabel,
  valueOf,
} from "../helpers";
import { importExclusionFor } from "../exclusions";
import type { AdapterParseResult, ParsedImportRow, StatementAdapter, TabularDocument } from "../types";

function pushRejected(
  rows: ParsedImportRow[],
  issues: AdapterParseResult["issues"],
  rowNumber: number,
  rowHash: string,
  raw: Record<string, unknown>,
  message: string,
): void {
  rows.push({ rowNumber, rowHash, raw, issue: message });
  issues.push({ rowNumber, severity: "error", message });
}

function wechatAccount(document: TabularDocument): string | undefined {
  const match = documentText(document, 12).match(/微信昵称[:：]\s*[\[【]([^\]】]+)[\]】]/);
  return match?.[1] ? `微信(${match[1].trim()})` : undefined;
}

export const wechatAdapter: StatementAdapter = {
  id: "wechat",
  sourceLabel: "微信",
  detect(document) {
    const text = documentText(document);
    const signature = text.includes("微信支付账单明细");
    const header = text.includes("交易时间") && text.includes("交易单号") && text.includes("支付方式");
    return {
      confidence: signature && header ? 1 : header ? 0.86 : 0,
      reason: signature ? "检测到微信支付账单签名" : header ? "检测到微信账单表头" : "未检测到微信账单特征",
    };
  },
  extractAccountHint: wechatAccount,
  parse(document) {
    const headerIndex = requireHeader(document, ["交易时间", "交易类型", "金额(元)", "交易单号"], "微信账单");
    const header = document.rows[headerIndex];
    const accountHint = wechatAccount(document);
    const rows: ParsedImportRow[] = [];
    const transactions: ParsedTransaction[] = [];
    const issues: AdapterParseResult["issues"] = [];

    if (!accountHint) issues.push({ severity: "error", message: "无法从微信账单中识别微信昵称" });

    for (const row of document.rows.slice(headerIndex + 1)) {
      if (row.cells.every((cell) => !cleanCell(cell))) continue;
      const raw = buildRaw(header, row);
      const rowHash = hashRaw("wechat", row.number, raw);
      const occurredAt = normalizeDate(valueOf(raw, "交易时间"));
      const amountMinor = moneyMinor(valueOf(raw, "金额(元)"));
      if (!occurredAt) {
        pushRejected(rows, issues, row.number, rowHash, raw, "交易时间无效");
        continue;
      }

      const status = statusFromLabel(valueOf(raw, "当前状态"));
      const direction = directionFromLabel(valueOf(raw, "收/支"));
      const externalId = valueOf(raw, "交易单号");
      const merchantOrderId = valueOf(raw, "商户单号");
      const paymentMethod = valueOf(raw, "支付方式");
      const note = valueOf(raw, "备注");
      const transaction: ParsedTransaction = {
        source: "wechat",
        sourceLabel: "微信",
        externalId: externalId && externalId !== "/" ? externalId : undefined,
        merchantOrderId: merchantOrderId && merchantOrderId !== "/" ? merchantOrderId : undefined,
        accountHint,
        occurredAt,
        flowDirection: direction,
        status,
        statementType: valueOf(raw, "交易类型") || "未知交易",
        counterparty: valueOf(raw, "交易对方"),
        description: valueOf(raw, "商品"),
        amountMinor,
        currency: "CNY",
        paymentMethod: paymentMethod && paymentMethod !== "/" ? paymentMethod : undefined,
        note: note && note !== "/" ? note : undefined,
        raw,
        rowNumber: row.number,
        rowHash,
      };
      transactions.push(transaction);
      rows.push({ rowNumber: row.number, rowHash, raw, transaction });

      if (direction === "neutral" && !/[\/不计收支]/.test(valueOf(raw, "收/支"))) {
        issues.push({ rowNumber: row.number, severity: "warning", message: "无法确定该微信流水的收支方向" });
      }
    }

    return { source: "wechat", sourceLabel: "微信", accountHint, encoding: document.encoding, rows, transactions, issues };
  },
};

function alipayAccount(document: TabularDocument): string | undefined {
  const text = documentText(document, 12);
  const match = text.match(/\u652f\u4ed8\u5b9d(?:\u8d26\u6237|\u8d26\u53f7)?[:\uff1a]\s*([^\r\n|]+)/) ?? text.match(/\u8d26(?:\u6237|\u53f7)[:\uff1a]\s*([^\r\n|]+)/);
  return match?.[1] ? `\u652f\u4ed8\u5b9d(${match[1].trim()})` : undefined;
}

function alipayValue(raw: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = valueOf(raw, key);
    if (value) return value;
  }
  return "";
}

function alipayHeaderIndex(document: TabularDocument): number {
  const modern = ["\u4ea4\u6613\u65f6\u95f4", "\u4ea4\u6613\u5206\u7c7b", "\u6536/\u652f", "\u91d1\u989d", "\u4ea4\u6613\u72b6\u6001", "\u4ea4\u6613\u8ba2\u5355\u53f7"];
  const legacy = ["\u4ea4\u6613\u53f7", "\u4ea4\u6613\u521b\u5efa\u65f6\u95f4", "\u91d1\u989d\uff08\u5143\uff09", "\u4ea4\u6613\u72b6\u6001"];
  return document.rows.findIndex((row) => {
    const headers = row.cells.map(cleanCell);
    return modern.every((name) => headers.includes(name)) || legacy.every((name) => headers.includes(name));
  });
}

function alipayDirection(raw: Record<string, unknown>, status: ParsedTransaction["status"]): FlowDirection {
  const declared = directionFromLabel(alipayValue(raw, "\u6536/\u652f", "\u6536\u652f"));
  if (declared !== "neutral") return declared;
  const fundsStatus = alipayValue(raw, "\u8d44\u91d1\u72b6\u6001");
  if (status === "refunded" || fundsStatus.includes("\u5df2\u6536\u5165")) return "in";
  if (fundsStatus.includes("\u5df2\u652f\u51fa")) return "out";
  return "neutral";
}

export const alipayAdapter: StatementAdapter = {
  id: "alipay",
  sourceLabel: "\u652f\u4ed8\u5b9d",
  detect(document) {
    const text = documentText(document);
    const signature = /\u652f\u4ed8\u5b9d(?:\u652f\u4ed8\u79d1\u6280\u6709\u9650\u516c\u53f8|\u4ea4\u6613\u8bb0\u5f55\u660e\u7ec6|\u4ea4\u6613\u660e\u7ec6)/.test(text);
    const header = alipayHeaderIndex(document) >= 0;
    return {
      confidence: signature && header ? 1 : header ? 0.86 : 0,
      reason: signature ? "\u68c0\u6d4b\u5230\u652f\u4ed8\u5b9d\u8d26\u5355\u7b7e\u540d" : header ? "\u68c0\u6d4b\u5230\u652f\u4ed8\u5b9d\u8d26\u5355\u8868\u5934" : "\u672a\u68c0\u6d4b\u5230\u652f\u4ed8\u5b9d\u8d26\u5355\u7279\u5f81",
    };
  },
  extractAccountHint: alipayAccount,
  parse(document) {
    const headerIndex = alipayHeaderIndex(document);
    if (headerIndex < 0) throw new Error("\u652f\u4ed8\u5b9d\u8d26\u5355\u7f3a\u5c11\u5fc5\u8981\u8868\u5934");
    const header = document.rows[headerIndex];
    const accountHint = alipayAccount(document);
    const rows: ParsedImportRow[] = [];
    const transactions: ParsedTransaction[] = [];
    const issues: AdapterParseResult["issues"] = [];

    if (!accountHint) issues.push({ severity: "error", message: "\u65e0\u6cd5\u4ece\u652f\u4ed8\u5b9d\u8d26\u5355\u4e2d\u8bc6\u522b\u8d26\u53f7" });

    for (const row of document.rows.slice(headerIndex + 1)) {
      if (row.cells.every((cell) => !cleanCell(cell))) continue;
      const raw = buildRaw(header, row);
      const externalId = alipayValue(raw, "\u4ea4\u6613\u8ba2\u5355\u53f7", "\u4ea4\u6613\u53f7");
      const occurredAt = normalizeDate(alipayValue(raw, "\u4ea4\u6613\u65f6\u95f4", "\u4ea4\u6613\u521b\u5efa\u65f6\u95f4"));
      if (!occurredAt && !/^\d/.test(externalId)) continue;

      const rowHash = hashRaw("alipay", row.number, raw);
      if (!occurredAt) {
        pushRejected(rows, issues, row.number, rowHash, raw, "\u4ea4\u6613\u65f6\u95f4\u65e0\u6548");
        continue;
      }

      const status = statusFromLabel(alipayValue(raw, "\u4ea4\u6613\u72b6\u6001"));
      const amountMinor = moneyMinor(alipayValue(raw, "\u91d1\u989d", "\u91d1\u989d\uff08\u5143\uff09"));
      const note = alipayValue(raw, "\u5907\u6ce8");
      const paymentMethod = alipayValue(raw, "\u6536/\u4ed8\u6b3e\u65b9\u5f0f", "\u4ed8\u6b3e\u65b9\u5f0f");
      const transaction: ParsedTransaction = {
        source: "alipay",
        sourceLabel: "\u652f\u4ed8\u5b9d",
        externalId: externalId || undefined,
        merchantOrderId: alipayValue(raw, "\u5546\u5bb6\u8ba2\u5355\u53f7") || undefined,
        accountHint,
        occurredAt,
        postedAt: normalizeDate(alipayValue(raw, "\u4ed8\u6b3e\u65f6\u95f4", "\u6700\u8fd1\u4fee\u6539\u65f6\u95f4")),
        flowDirection: alipayDirection(raw, status),
        status,
        statementType: alipayValue(raw, "\u4ea4\u6613\u5206\u7c7b", "\u7c7b\u578b") || "\u672a\u77e5\u4ea4\u6613",
        counterparty: alipayValue(raw, "\u4ea4\u6613\u5bf9\u65b9"),
        description: alipayValue(raw, "\u5546\u54c1\u8bf4\u660e", "\u5546\u54c1\u540d\u79f0"),
        amountMinor,
        currency: "CNY",
        paymentMethod: paymentMethod && paymentMethod !== "/" ? paymentMethod : undefined,
        note: note && note !== "/" ? note : undefined,
        raw,
        rowNumber: row.number,
        rowHash,
      };
      const exclusion = importExclusionFor(transaction);
      if (exclusion) {
        rows.push({ rowNumber: row.number, rowHash, raw, excludedTransaction: transaction, exclusion });
        continue;
      }

      transactions.push(transaction);
      rows.push({ rowNumber: row.number, rowHash, raw, transaction });
    }

    return { source: "alipay", sourceLabel: "\u652f\u4ed8\u5b9d", accountHint, encoding: document.encoding, rows, transactions, issues };
  },
};
