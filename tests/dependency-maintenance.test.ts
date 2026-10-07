import { Readable } from "node:stream";

import ExcelJS from "exceljs";
import { expect, it } from "vitest";

it("D01 preserves ExcelJS data-bar writing and streaming workbook reads", async () => {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("合成账单");
  worksheet.addRows([["金额"], [12.35]]);

  // ExcelJS generates an identifier with uuid for this type of data bar.
  worksheet.addConditionalFormatting({
    ref: "A2",
    rules: [{ type: "dataBar", priority: 1, gradient: false, cfvo: [{ type: "min" }, { type: "max" }] }],
  });

  const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
  // The streaming reader uses unzipper to read the generated workbook.
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([bytes]), {});
  const cells: ExcelJS.CellValue[] = [];
  for await (const sheet of reader) {
    for await (const row of sheet) cells.push(row.getCell(1).value);
  }

  expect(cells).toEqual(["金额", 12.35]);
});
