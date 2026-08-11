import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { runMigrations } from "@/infrastructure/sqlite/migrations";
import { withTransaction } from "@/infrastructure/sqlite/unit-of-work";

it("rolls back all pending migrations and protects the exact applied history", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "billing-migrations-"));
  const db = new DatabaseSync(":memory:");
  try {
    const first = path.join(folder, "0000_base.sql");
    const second = path.join(folder, "0001_delta.sql");
    writeFileSync(first, "CREATE TABLE sample (id INTEGER PRIMARY KEY)");
    writeFileSync(second, "INSERT INTO absent VALUES (1)");
    expect(() => runMigrations(db, folder)).toThrow(/absent/);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).toEqual([]);

    writeFileSync(second, "INSERT INTO sample VALUES (7)");
    runMigrations(db, folder);
    runMigrations(db, folder);
    expect(db.prepare("SELECT id FROM sample").all()).toEqual([{ id: 7 }]);
    writeFileSync(first, "CREATE TABLE sample (id INTEGER PRIMARY KEY, altered INTEGER)");
    expect(() => runMigrations(db, folder)).toThrow(/已执行的数据库迁移被修改/);
    rmSync(second);
    writeFileSync(first, "CREATE TABLE sample (id INTEGER PRIMARY KEY)");
    expect(() => runMigrations(db, folder)).toThrow(/迁移历史不匹配/);
  } finally { db.close(); rmSync(folder, { recursive: true, force: true }); }
});

it("rolls back synchronous creation when a callback accidentally returns a promise", () => {
  const db = new DatabaseSync(":memory:");
  try {
    expect(() => withTransaction(db, "write", db => {
      db.exec("CREATE TABLE tentative(n INTEGER)");
      return Promise.resolve(12);
    })).toThrow(/callbacks must be synchronous/);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'tentative'").get()).toBeUndefined();
  } finally { db.close(); }
});
