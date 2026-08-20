import ExcelJS from "exceljs";
import iconv from "iconv-lite";
import { describe, expect, it } from "vitest";

import type { SourceKind } from "@/domain/ledger/contracts";
import { detectStatementAdapter } from "@/infrastructure/statements/adapters";
import { summarizeImportExclusions } from "@/infrastructure/statements/exclusions";
import { semanticFingerprint, sourceIdentity } from "@/infrastructure/statements/helpers";
import { readTabularFile } from "@/infrastructure/statements/reader";
import type { TabularDocument, UploadLike } from "@/infrastructure/statements/types";

function delimited(rows: string[][], delimiter = ","): string {
  return rows.map((row) => row.map((cell) =>
    cell.includes(delimiter) || /["\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell,
  ).join(delimiter)).join("\r\n");
}

async function parseStatement(
  upload: UploadLike,
  source: SourceKind,
  encoding: string,
  format: TabularDocument["format"] = "csv",
) {
  const { document, bytes } = await readTabularFile(upload);
  expect(document).toMatchObject({ fileName: upload.name, encoding, format });
  const detection = detectStatementAdapter(document);
  expect(detection?.adapter.id).toBe(source);
  if (!detection) throw new Error(`No adapter recognized ${upload.name}`);
  const parsed = detection.adapter.parse(document);
  expect(parsed).toMatchObject({ source, encoding });
  return { parsed, bytes };
}

const wechatHeader = [
  "交易时间", "交易类型", "交易对方", "商品", "收/支", "金额(元)", "支付方式", "当前状态", "交易单号", "商户单号", "备注",
];
const creditHeader = [
  "交易日期", "记账日期", "摘要", "交易场所", "记账币种", "交易币种", "记账金额(收入)",
  "记账金额(支出)", "交易金额(收入)", "交易金额(支出)", "对方户名",
];

describe("I01 statement formats", () => {
  it("maps WeChat UTF-8 BOM CSV to a normalized transaction and its raw evidence", async () => {
    const text = delimited([
      ["微信支付账单明细"],
      ["微信昵称：[合成用户]"],
      wechatHeader,
      ["2024/2/3 8:09:10", "商户消费", "合成商户", '买 "咖啡", 大杯', "支出", "￥12.35", "零钱", "支付成功", "wx-0001", "/", "/"],
    ]);
    const { parsed } = await parseStatement({ name: "wechat.CSV", data: Buffer.from(`\uFEFF${text}`) }, "wechat", "utf-8");

    expect(parsed.issues).toEqual([]);
    expect(parsed.transactions).toHaveLength(1);
    const [transaction] = parsed.transactions;
    expect(transaction).toMatchObject({
      source: "wechat", sourceLabel: "微信", accountHint: "微信(合成用户)", occurredAt: "2024-02-03T08:09:10",
      statementType: "商户消费", counterparty: "合成商户", description: '买 "咖啡", 大杯', flowDirection: "out",
      status: "settled", amountMinor: 1235, currency: "CNY", externalId: "wx-0001", paymentMethod: "零钱", rowNumber: 4,
    });
    expect(transaction.merchantOrderId).toBeUndefined();
    expect(transaction.note).toBeUndefined();
    expect(transaction.raw).toMatchObject({ "交易时间": "2024/2/3 8:09:10", "金额(元)": "￥12.35", "商户单号": "/" });
    expect(parsed.rows).toEqual([{ rowNumber: 4, rowHash: transaction.rowHash, raw: transaction.raw, transaction }]);

    const duplicateEvidence = { ...transaction, raw: {}, rowNumber: 8, rowHash: "another-evidence" };
    expect(sourceIdentity(transaction)).toMatch(/^[a-f0-9]{64}$/);
    expect(sourceIdentity(duplicateEvidence)).toBe(sourceIdentity(transaction));
    expect(semanticFingerprint(duplicateEvidence)).toBe(semanticFingerprint(transaction));
    expect(semanticFingerprint({ ...duplicateEvidence, amountMinor: 1236 })).not.toBe(semanticFingerprint(transaction));
  });

  it("maps modern Alipay GB18030 TXT and reports the income policy exclusion", async () => {
    const text = delimited([
      ["支付宝交易记录明细"],
      ["支付宝账户：synthetic@example.invalid"],
      ["交易时间", "交易分类", "交易对方", "商品说明", "收/支", "金额", "收/付款方式", "交易状态", "交易订单号", "商家订单号"],
      ["2024.2.3 7:08", "餐饮美食", "合成餐厅", "午餐", "支出", "8.09", "余额", "交易成功", "10001", "merchant-1"],
      ["2024.2.4 2:03", "投资理财", "余额宝", "余额宝-2024.02.04-收益发放", "收入", "0.23", "余额宝", "交易成功", "10002", ""],
      ["交易合计：2笔"],
    ]);
    const { parsed } = await parseStatement({ name: "alipay.txt", data: iconv.encode(text, "gb18030") }, "alipay", "gb18030");

    expect(parsed.issues).toEqual([]);
    expect(parsed.transactions).toMatchObject([{
      source: "alipay", accountHint: "支付宝(synthetic@example.invalid)", occurredAt: "2024-02-03T07:08:00",
      rowNumber: 4, statementType: "餐饮美食", description: "午餐", flowDirection: "out", status: "settled",
      amountMinor: 809, currency: "CNY", externalId: "10001", merchantOrderId: "merchant-1", paymentMethod: "余额",
    }]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[1]).toMatchObject({
      rowNumber: 5, excludedTransaction: { amountMinor: 23, externalId: "10002", description: "余额宝-2024.02.04-收益发放" },
      exclusion: { code: "alipay_yuebao_daily_income", label: "余额宝每日收益" },
    });
    expect(parsed.rows[1].transaction).toBeUndefined();
    expect(summarizeImportExclusions(parsed.rows)).toMatchObject([{ code: "alipay_yuebao_daily_income", count: 1 }]);
  });

  it("maps legacy Alipay headers and derives the direction of a refund", async () => {
    const text = delimited([
      ["支付宝科技有限公司"],
      ["账号：legacy@example.invalid"],
      ["交易号", "交易创建时间", "付款时间", "金额（元）", "交易状态", "商品名称", "类型"],
      ["20001", "2024-02-03 10:00", "2024-02-03 10:01", "3.20", "退款成功", "退款样例", "退款"],
    ]);
    const { parsed } = await parseStatement({ name: "legacy.csv", data: Buffer.from(text) }, "alipay", "utf-8");

    expect(parsed.issues).toEqual([]);
    expect(parsed.transactions).toMatchObject([{
      source: "alipay", accountHint: "支付宝(legacy@example.invalid)", occurredAt: "2024-02-03T10:00:00",
      postedAt: "2024-02-03T10:01:00", statementType: "退款", description: "退款样例",
      status: "refunded", flowDirection: "in", amountMinor: 320, currency: "CNY", externalId: "20001", rowNumber: 4,
    }]);
  });

  it("maps CCB UTF-16 LE CSV using the signed amount and ignores a total row", async () => {
    const text = delimited([
      ["中国建设银行个人活期账户全部交易明细"],
      ["卡号/账号：0000000000004321"],
      ["摘要", "交易日期", "交易金额", "对方账号与户名", "账户余额", "币别", "交易地点/附言"],
      ["消费", "20240203", "-1,234.56", "合成收款方", "1000.00", "人民币", "测试附言"],
      ["合计", "", "-1,234.56"],
    ]);
    const data = Buffer.concat([Buffer.from([0xff, 0xfe]), iconv.encode(text, "utf16-le")]);
    const { parsed } = await parseStatement({ name: "ccb.csv", data }, "ccb_debit", "utf16-le");

    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.transactions).toMatchObject([{
      source: "ccb_debit", accountHint: "建设银行借记卡(4321)", occurredAt: "2024-02-03T00:00:00", rowNumber: 4,
      statementType: "消费", counterparty: "合成收款方", description: "测试附言", note: "测试附言 / 合成收款方",
      flowDirection: "out", status: "settled", amountMinor: 123456, currency: "CNY",
    }]);
    expect(sourceIdentity(parsed.transactions[0])).toBeUndefined();
  });

  it("maps ICBC debit UTF-16 BE tab-delimited TXT using the booked income", async () => {
    const text = delimited([
      ["明细查询文件下载"],
      ["卡号：0000000000001984"],
      ["子账户序号", "交易日期", "摘要", "交易场所", "交易币种", "记账币种", "记账金额(收入)", "记账金额(支出)", "交易金额(收入)"],
      ["1", "20240203", "入账", "合成网点", "USD", "人民币", "2.50", "-", "99.00"],
    ], "\t");
    const encoded = Buffer.concat([Buffer.from([0xfe, 0xff]), iconv.encode(text, "utf16-be")]);
    const padded = Buffer.concat([Buffer.from([0]), encoded, Buffer.from([0])]);
    const data = new Uint8Array(padded.buffer, padded.byteOffset + 1, encoded.length);
    const { parsed, bytes } = await parseStatement({ name: "debit.txt", data }, "icbc_debit", "utf16-be");

    expect(bytes.equals(encoded)).toBe(true);
    expect(parsed.issues).toEqual([]);
    expect(parsed.transactions).toMatchObject([{
      source: "icbc_debit", accountHint: "工商银行借记卡(1984)", occurredAt: "2024-02-03T00:00:00", rowNumber: 4,
      statementType: "入账", counterparty: "合成网点", flowDirection: "in", status: "settled", amountMinor: 250, currency: "CNY",
    }]);
  });

  it("maps ICBC UnionPay CSV and falls back to unbooked transaction values", async () => {
    const text = delimited([
      ["明细查询文件下载"],
      ["卡号：6200000000006204"],
      creditHeader,
      ["2024-2-3", "2024-2-4", "消费", "合成地点", "", "港币", "", "0", "", "48.50", "合成商户"],
    ]);
    const { parsed } = await parseStatement({ name: "credit.csv", data: Buffer.from(text) }, "icbc_credit_unionpay", "utf-8");

    expect(parsed.issues).toEqual([]);
    expect(parsed.transactions).toMatchObject([{
      source: "icbc_credit_unionpay", accountHint: "工商银行银联信用卡(6204)",
      occurredAt: "2024-02-03T00:00:00", postedAt: "2024-02-04T00:00:00", rowNumber: 4,
      statementType: "消费", counterparty: "合成商户", description: "合成地点", note: "合成商户",
      flowDirection: "out", status: "settled", amountMinor: 4850, currency: "HKD",
    }]);
  });

  it("maps ICBC Visa XLSX from a File using first-sheet dates and formula results", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("合成信用卡账单").addRows([
      ["明细查询文件下载"],
      ["卡号：4000000000004412"],
      creditHeader,
      [new Date(2024, 1, 3, 8, 9, 10), "20240204", "消费", "合成场所", "美元", "人民币", "-",
        { formula: "10+1.2", result: 11.2 }, "-", "78.34", "合成商户"],
    ]);
    workbook.addWorksheet("非首张表").addRow(["本页不应被解析"]);
    const workbookBytes = new Uint8Array(await workbook.xlsx.writeBuffer());
    const file = new File([workbookBytes], "credit.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const { parsed, bytes } = await parseStatement(file, "icbc_credit_visa", "binary", "xlsx");

    expect(bytes.equals(workbookBytes)).toBe(true);
    expect(parsed.issues).toEqual([]);
    expect(parsed.transactions).toMatchObject([{
      source: "icbc_credit_visa", accountHint: "工商银行 VISA 信用卡(4412)",
      occurredAt: "2024-02-03T08:09:10", postedAt: "2024-02-04T00:00:00", rowNumber: 4,
      statementType: "消费", counterparty: "合成商户", description: "合成场所",
      flowDirection: "out", status: "settled", amountMinor: 1120, currency: "USD",
    }]);
  });

  it("keeps rejected WeChat row evidence without emitting a transaction", async () => {
    const text = delimited([
      ["微信支付账单明细"],
      ["微信昵称：[合成用户]"],
      wechatHeader,
      ["not-a-date", "商户消费", "合成商户", "订单", "支出", "3.10", "零钱", "支付成功", "wx-0002", "/", "/"],
    ]);
    const { parsed } = await parseStatement({ name: "invalid-row.csv", data: Buffer.from(text) }, "wechat", "utf-8");

    expect(parsed.transactions).toEqual([]);
    expect(parsed.rows).toMatchObject([{ rowNumber: 4, raw: { "交易时间": "not-a-date" }, issue: "交易时间无效" }]);
    expect(parsed.issues).toEqual([{ rowNumber: 4, severity: "error", message: "交易时间无效" }]);
  });

  it("rejects malformed CSV quoting and does not guess an unknown statement source", async () => {
    const brokenCsv = Buffer.from('日期,金额\r\n"unclosed,42');
    await expect(readTabularFile({ name: "broken.csv", data: brokenCsv })).rejects.toThrow("CSV 引号结构无效");
    const { document } = await readTabularFile({
      name: "unknown.csv", data: Buffer.from("日期,备注,金额\r\n2024-02-03,合成记录,4.00"),
    });
    expect(detectStatementAdapter(document)).toBeUndefined();
  });
});
