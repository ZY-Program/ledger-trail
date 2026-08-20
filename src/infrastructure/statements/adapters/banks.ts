import type { ParsedTransaction, SourceKind } from "@/domain/ledger/contracts";

import {
  buildRaw,
  cleanCell,
  documentText,
  hashRaw,
  mapCurrency,
  maskAccount,
  moneyMinor,
  normalizeDate,
  requireHeader,
  signedMinor,
  valueOf,
} from "../helpers";
import type { AdapterParseResult, ParsedImportRow, StatementAdapter, TabularDocument } from "../types";

function ccbAccount(document: TabularDocument): string | undefined {
  const match = documentText(document, 6).match(/卡号\/账号[:：]\s*([^,|\s]+)/);
  return match?.[1] ? maskAccount("建设银行借记卡", match[1]) : undefined;
}

export const ccbDebitAdapter: StatementAdapter = {
  id: "ccb_debit",
  sourceLabel: "建设银行借记卡",
  detect(document) {
    const text = documentText(document);
    const signature = text.includes("中国建设银行个人活期账户全部交易明细");
    const header = text.includes("交易金额") && text.includes("对方账号与户名") && text.includes("账户余额");
    return {
      confidence: signature && header ? 1 : header ? 0.9 : 0,
      reason: signature ? "检测到建设银行活期账单签名" : header ? "检测到建设银行账单表头" : "未检测到建设银行账单特征",
    };
  },
  extractAccountHint: ccbAccount,
  parse(document) {
    const headerIndex = requireHeader(document, ["摘要", "交易日期", "交易金额", "对方账号与户名"], "建设银行账单");
    const header = document.rows[headerIndex];
    const accountHint = ccbAccount(document);
    const rows: ParsedImportRow[] = [];
    const transactions: ParsedTransaction[] = [];
    const issues: AdapterParseResult["issues"] = [];
    if (!accountHint) issues.push({ severity: "error", message: "无法从建设银行账单中识别卡号/账号" });

    for (const row of document.rows.slice(headerIndex + 1)) {
      if (row.cells.every((cell) => !cleanCell(cell))) continue;
      const raw = buildRaw(header, row);
      const occurredAt = normalizeDate(valueOf(raw, "交易日期"));
      if (!occurredAt) continue;
      const rowHash = hashRaw("ccb_debit", row.number, raw);
      const signedAmount = signedMinor(valueOf(raw, "交易金额"));
      const direction = signedAmount > 0 ? "in" : signedAmount < 0 ? "out" : "neutral";
      const counterparty = valueOf(raw, "对方账号与户名");
      const description = valueOf(raw, "交易地点/附言");
      const transaction: ParsedTransaction = {
        source: "ccb_debit",
        sourceLabel: "建设银行借记卡",
        accountHint,
        occurredAt,
        flowDirection: direction,
        status: "settled",
        statementType: valueOf(raw, "摘要") || "银行交易",
        counterparty,
        description,
        amountMinor: Math.abs(signedAmount),
        currency: mapCurrency(valueOf(raw, "币别")),
        note: [description, counterparty].filter(Boolean).join(" / ") || undefined,
        raw,
        rowNumber: row.number,
        rowHash,
      };
      transactions.push(transaction);
      rows.push({ rowNumber: row.number, rowHash, raw, transaction });
    }

    return {
      source: "ccb_debit",
      sourceLabel: "建设银行借记卡",
      accountHint,
      encoding: document.encoding,
      rows,
      transactions,
      issues,
    };
  },
};

function icbcCardNumber(document: TabularDocument): string | undefined {
  const match = documentText(document, 8).match(/卡号[:：]\s*([^,|\r\n]+)/);
  return match?.[1] ? cleanCell(match[1]).replace(/\s+/g, "") : undefined;
}

function icbcAccount(document: TabularDocument, label: string): string | undefined {
  const number = icbcCardNumber(document);
  if (!number) return undefined;
  const lastFour = number.match(/(\d{4})$/)?.[1];
  return lastFour ? `${label}(${lastFour})` : `${label}(${number})`;
}

interface IcbcAdapterConfig {
  id: SourceKind;
  label: string;
  kind: "debit" | "unionpay" | "visa";
}

function createIcbcAdapter(config: IcbcAdapterConfig): StatementAdapter {
  const extractAccountHint = (document: TabularDocument) => icbcAccount(document, config.label);
  return {
    id: config.id,
    sourceLabel: config.label,
    detect(document) {
      const text = documentText(document);
      if (!text.includes("明细查询文件下载") && !text.includes("记账金额(收入)")) {
        return { confidence: 0, reason: "未检测到工商银行账单特征" };
      }

      const isDebit = text.includes("子账户序号") || (text.includes("钞/汇") && !text.includes("记账日期"));
      const cardNumber = icbcCardNumber(document) ?? "";
      const fileName = document.fileName.toLowerCase();
      if (config.kind === "debit") {
        return {
          confidence: isDebit ? 1 : 0,
          reason: isDebit ? "检测到工商银行借记卡账单表头" : "账单不是工商银行借记卡格式",
        };
      }

      if (isDebit) return { confidence: 0, reason: "账单是工商银行借记卡格式" };
      const visa = /^4/.test(cardNumber) || fileName.includes("visa");
      const unionpay = /^62/.test(cardNumber) || fileName.includes("unionpay") || fileName.includes("银联");
      const matches = config.kind === "visa" ? visa : unionpay;
      return {
        confidence: matches ? 1 : config.kind === "unionpay" ? 0.61 : 0.6,
        reason: matches ? `依据卡号段识别为${config.label}` : `检测到工商银行信用卡通用表头，无法完全确认卡组织`,
      };
    },
    extractAccountHint,
    parse(document) {
      const headerIndex = requireHeader(
        document,
        ["交易日期", "摘要", "交易场所", "记账金额(收入)", "记账金额(支出)"],
        `${config.label}账单`,
      );
      const header = document.rows[headerIndex];
      const accountHint = extractAccountHint(document);
      const rows: ParsedImportRow[] = [];
      const transactions: ParsedTransaction[] = [];
      const issues: AdapterParseResult["issues"] = [];
      if (!accountHint) issues.push({ severity: "error", message: `无法从${config.label}账单中识别卡号` });

      for (const row of document.rows.slice(headerIndex + 1)) {
        if (row.cells.every((cell) => !cleanCell(cell))) continue;
        const raw = buildRaw(header, row);
        const occurredAt = normalizeDate(valueOf(raw, "交易日期"));
        if (!occurredAt) continue; // 空行与末尾币种合计。

        const rowHash = hashRaw(config.id, row.number, raw);
        const bookedIncome = moneyMinor(valueOf(raw, "记账金额(收入)"));
        const bookedExpense = moneyMinor(valueOf(raw, "记账金额(支出)"));
        const transactionIncome = moneyMinor(valueOf(raw, "交易金额(收入)"));
        const transactionExpense = moneyMinor(valueOf(raw, "交易金额(支出)"));
        const income = bookedIncome || transactionIncome;
        const expense = bookedExpense || transactionExpense;
        const amountMinor = income || expense;
        const direction = income > 0 && expense === 0 ? "in" : expense > 0 && income === 0 ? "out" : "neutral";
        const statementType = valueOf(raw, "摘要") || "银行交易";
        const place = valueOf(raw, "交易场所");
        const counterparty = valueOf(raw, "对方户名") || place;
        const currency = mapCurrency(valueOf(raw, "记账币种") || valueOf(raw, "交易币种"));
        const transaction: ParsedTransaction = {
          source: config.id,
          sourceLabel: config.label,
          accountHint,
          occurredAt,
          postedAt: normalizeDate(valueOf(raw, "记账日期")),
          flowDirection: direction,
          status: "settled",
          statementType,
          counterparty,
          description: place,
          amountMinor,
          currency,
          note: valueOf(raw, "对方户名") || undefined,
          raw,
          rowNumber: row.number,
          rowHash,
        };
        transactions.push(transaction);
        rows.push({ rowNumber: row.number, rowHash, raw, transaction });
      }

      return { source: config.id, sourceLabel: config.label, accountHint, encoding: document.encoding, rows, transactions, issues };
    },
  };
}

export const icbcDebitAdapter = createIcbcAdapter({ id: "icbc_debit", label: "工商银行借记卡", kind: "debit" });
export const icbcUnionPayAdapter = createIcbcAdapter({
  id: "icbc_credit_unionpay",
  label: "工商银行银联信用卡",
  kind: "unionpay",
});
export const icbcVisaAdapter = createIcbcAdapter({
  id: "icbc_credit_visa",
  label: "工商银行 VISA 信用卡",
  kind: "visa",
});
