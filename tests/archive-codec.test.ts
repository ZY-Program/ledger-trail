import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { ARCHIVE_TABLES, CSV_TABLES, encodeCsvArchive, encodeJsonArchive } from "../src/infrastructure/archive/codec";

const jsonTables = [
  "accounts",
  "import_batches",
  "import_files",
  "raw_rows",
  "source_transactions",
  "source_transaction_evidence",
  "ordered_reconciliation_groups",
  "ordered_reconciliation_members",
  "ordered_reconciliation_allocations",
  "economic_events",
  "event_transactions",
  "postings",
  "audit_logs",
];

const csvTables = [
  "source_transactions",
  "ordered_reconciliation_groups",
  "ordered_reconciliation_members",
  "ordered_reconciliation_allocations",
  "economic_events",
  "postings",
  "accounts",
];

describe("archive codec", () => {
  it("encodes version 3 JSON in archive table order without transforming cells or reordering rows", () => {
    const exportedAt = "2026-01-02T03:04:05.000Z";
    const transactions = [
      { id: 2, amount_minor: -250, label: "=1+2", metadata: { sample: true }, extra: null },
      { id: 1, amount_minor: 100, label: "示例" },
    ];
    const snapshot = { source_transactions: transactions, accounts: [], ignored_table: [{ id: 3 }] };
    const tables = Object.fromEntries(jsonTables.map((table) => [table, table === "source_transactions" ? transactions : []]));

    expect(ARCHIVE_TABLES).toEqual(jsonTables);
    expect(encodeJsonArchive(snapshot, exportedAt)).toBe(JSON.stringify({ version: 3, exportedAt, tables }, null, 2));
  });

  it("writes ordered CSV ZIP entries with legacy BOM, CRLF, headers, quoting, and empty-table bytes", async () => {
    const bytes = await encodeCsvArchive({
      source_transactions: [
        { id: 2, description: '支付,"转账"\r\n下一行', amount_minor: -123, note: null, detail: { sample: true } },
        { detail: false, amount_minor: 0, description: "普通", id: 1, note: undefined, extra: "not exported" },
      ],
      accounts: [],
      raw_rows: [{ id: 1 }],
    });
    const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(CSV_TABLES).toEqual(csvTables);
    expect(Object.keys(zip.files)).toEqual(csvTables.map((table) => `${table}.csv`));
    expect(await zip.file("source_transactions.csv")?.async("string")).toBe(
      "\uFEFFid,description,amount_minor,note,detail\r\n" +
      "2,\"支付,\"\"转账\"\"\r\n下一行\",'-123,,\"{\"\"sample\"\":true}\"\r\n" +
      "1,普通,0,,false\r\n",
    );
    const transactionBytes = await zip.file("source_transactions.csv")?.async("uint8array");
    expect(Array.from(transactionBytes?.slice(0, 3) ?? [])).toEqual([0xef, 0xbb, 0xbf]);
    expect(await zip.file("accounts.csv")?.async("uint8array")).toEqual(new Uint8Array());
    expect(await zip.file("postings.csv")?.async("uint8array")).toEqual(new Uint8Array());
  });

  it("prefixes legacy formula-leading cells and headers before CSV quoting", async () => {
    const bytes = await encodeCsvArchive({
      accounts: [
        { "+header": "=SUM(1,2)", plus: "+1+2", minus: "-text", at: "@SUM(A1)", leading_space: " =1", literal: "'=1" },
      ],
    });
    const zip = await JSZip.loadAsync(bytes);

    expect(await zip.file("accounts.csv")?.async("string")).toBe(
      "\uFEFF'+header,plus,minus,at,leading_space,literal\r\n" +
      "\"'=SUM(1,2)\",'+1+2,'-text,'@SUM(A1), =1,'=1\r\n",
    );
  });
});
