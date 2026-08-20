import path from "node:path";

import ExcelJS from "exceljs";
import iconv from "iconv-lite";
import Papa from "papaparse";

import type { ImportFileInput, TabularDocument, TabularRow, UploadLike } from "./types";

const CSV_EXTENSIONS = new Set([".csv", ".txt"]);
const XLSX_EXTENSIONS = new Set([".xlsx"]);

function trimTrailingEmpty(cells: string[]): string[] {
  let last = cells.length;
  while (last > 0 && cells[last - 1] === "") last -= 1;
  return cells.slice(0, last);
}

function stringifyCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    const hour = String(value.getHours()).padStart(2, "0");
    const minute = String(value.getMinutes()).padStart(2, "0");
    const second = String(value.getSeconds()).padStart(2, "0");
    return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
  }
  if (typeof value === "object" && value && "text" in value) return String(value.text ?? "");
  if (typeof value === "object" && value && "result" in value) return String(value.result ?? "");
  return String(value);
}

function decodeCsv(bytes: Buffer): { text: string; encoding: string } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: iconv.decode(bytes.subarray(2), "utf16-le"), encoding: "utf16-le" };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: iconv.decode(bytes.subarray(2), "utf16-be"), encoding: "utf16-be" };
  }

  const utf8Bytes = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(utf8Bytes);
    return { text, encoding: "utf-8" };
  } catch {
    return { text: iconv.decode(bytes, "gb18030"), encoding: "gb18030" };
  }
}

function readCsv(fileName: string, bytes: Buffer): TabularDocument {
  const decoded = decodeCsv(bytes);
  const parsed = Papa.parse<string[]>(decoded.text.replace(/^\uFEFF/, ""), {
    skipEmptyLines: false,
  });

  if (parsed.errors.some((error) => error.type === "Quotes")) {
    const first = parsed.errors.find((error) => error.type === "Quotes");
    throw new Error(`CSV 引号结构无效${first?.row === undefined ? "" : `（第 ${first.row + 1} 行）`}`);
  }

  return {
    fileName,
    encoding: decoded.encoding,
    format: "csv",
    rows: parsed.data.map((cells, index) => ({
      number: index + 1,
      cells: trimTrailingEmpty(cells.map((cell) => String(cell ?? ""))),
    })),
  };
}

async function readXlsx(fileName: string, bytes: Buffer): Promise<TabularDocument> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new Error("Excel 文件中没有工作表");

  const rows: TabularRow[] = [];
  worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    rows.push({ number: rowNumber, cells: trimTrailingEmpty(values.map(stringifyCell)) });
  });

  return { fileName, encoding: "binary", format: "xlsx", rows };
}

export async function toImportFileInput(file: UploadLike): Promise<ImportFileInput> {
  if ("data" in file) return file;
  return {
    name: file.name,
    data: Buffer.from(await file.arrayBuffer()),
    size: file.size,
    type: file.type,
  };
}

export async function readTabularFile(file: UploadLike): Promise<{ document: TabularDocument; bytes: Buffer }> {
  const input = await toImportFileInput(file);
  const bytes = Buffer.isBuffer(input.data)
    ? input.data
    : input.data instanceof ArrayBuffer
      ? Buffer.from(input.data)
      : Buffer.from(input.data.buffer, input.data.byteOffset, input.data.byteLength);
  const extension = path.extname(input.name).toLowerCase();

  if (CSV_EXTENSIONS.has(extension)) return { document: readCsv(input.name, bytes), bytes };
  if (XLSX_EXTENSIONS.has(extension)) return { document: await readXlsx(input.name, bytes), bytes };
  throw new Error(`不支持的账单文件类型：${extension || "无扩展名"}`);
}
