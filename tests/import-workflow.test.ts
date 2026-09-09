import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { commitImport, previewImport, recoverImport } from "@/application/imports/import";
import { closeDatabase, getNativeDb } from "@/infrastructure/sqlite";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";
import { syntheticWechat } from "./fixtures/wechat";

afterEach(cleanupTestLedgers);

it("resumes a preview after close; a failed receipt rolls back all business state and retry returns stable proof", async () => {
  const { directory, databasePath, sqlite } = createTestLedger();
  const options = { dataDirectory: directory, databasePath };
  const bytes = Buffer.from(syntheticWechat);
  const preview = await previewImport([{ name: "synthetic.csv", data: bytes }], options);
  expect(preview.canCommit).toBe(true);
  expect(sqlite.prepare("SELECT count(*) AS n FROM raw_rows").get()).toEqual({ n: 0 });
  expect(existsSync(path.join(directory, "imports"))).toBe(false);

  closeDatabase(databasePath);
  const db = getNativeDb({ path: databasePath });
  expect(recoverImport(preview.previewId, databasePath)).toEqual({ state: "pending", preview });
  db.exec(`CREATE TRIGGER fail_receipt BEFORE UPDATE ON import_workflows WHEN new.state = 'committed'
    BEGIN SELECT raise(ABORT, 'record receipt interrupted'); END`);
  expect(() => commitImport(preview.previewId, options)).toThrow(/interrupted/);
  expect(db.prepare("SELECT count(*) AS n FROM import_batches").get()).toEqual({ n: 0 });
  expect(db.prepare("SELECT count(*) AS n FROM source_transactions").get()).toEqual({ n: 0 });
  expect(recoverImport(preview.previewId, databasePath).state).toBe("pending");
  // A fully published immutable object is safe to reuse, never a partial file or ledger row.
  expect(readdirSync(path.join(directory, "imports"))).toHaveLength(1);

  db.exec("DROP TRIGGER fail_receipt");
  const result = commitImport(preview.previewId, options);
  expect(result).toMatchObject({ insertedRows: 1, duplicateRows: 0, rejectedRows: 0 });
  expect(db.prepare("SELECT amount_minor FROM source_transactions").get()).toEqual({ amount_minor: 1234 });
  const stored = db.prepare("SELECT stored_path FROM import_files").get() as { stored_path: string };
  expect(readFileSync(stored.stored_path)).toEqual(bytes);
  closeDatabase(databasePath);
  expect(commitImport(preview.previewId, options)).toEqual(result);
  expect(recoverImport(preview.previewId, databasePath)).toEqual({ state: "committed", result });
  expect(() => commitImport(preview.previewId, { ...options, accountMappings: { [preview.files[0].token]: 99 } })).toThrow(/其他账户映射/);

  const duplicate = await previewImport([{ name: "copy.csv", data: bytes }], options);
  expect(duplicate.files[0].duplicateFile).toBe(true);
  expect(commitImport(duplicate.previewId, options)).toMatchObject({ batchId: null, insertedRows: 0, duplicateRows: 1 });
});

it("rejects an expired preview before writing archive or ledger entries", async () => {
  const { sqlite, directory, databasePath } = createTestLedger();
  const preview = await previewImport([{ name: "synthetic.csv", data: Buffer.from(syntheticWechat) }], { databasePath });
  sqlite.prepare("UPDATE import_workflows SET expires_at = 0 WHERE id = ?").run(preview.previewId);
  expect(() => commitImport(preview.previewId, { databasePath, dataDirectory: directory })).toThrow(/已过期/);
  expect(existsSync(path.join(directory, "imports"))).toBe(false);
});

it("returns a recoverable mapping error when the matching source account was archived", async () => {
  const { sqlite, directory, databasePath } = createTestLedger();
  const options = { databasePath, dataDirectory: directory };
  const preview = await previewImport([{ name: "archived.csv", data: Buffer.from(syntheticWechat) }], options);
  sqlite.prepare("INSERT INTO accounts(name,kind,source,account_hint,is_archived) VALUES ('历史','asset','wechat',?,1)").run(preview.files[0].accountHint!);
  expect(() => commitImport(preview.previewId, options)).toThrow(/请先恢复或改选其他账户/);
  expect(sqlite.prepare("SELECT count(*) AS n FROM import_batches").get()).toEqual({ n: 0 });
  expect(recoverImport(preview.previewId, databasePath).state).toBe("pending");
  sqlite.exec("UPDATE accounts SET is_archived = 0");
  expect(commitImport(preview.previewId, options).insertedRows).toBe(1);
});
