import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { withTransaction } from "./unit-of-work";

export function runMigrations(sqlite: DatabaseSync, folder: string): void {
  const plan = readdirSync(folder).filter((name) => /^\d+.*\.sql$/.test(name)).sort().map((name) => {
    const sql = readFileSync(path.join(folder, name), "utf8");
    return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  });
  if (!plan.length) throw new Error("迁移目录为空，拒绝打开账本");

  // Check and migrate under the same writer lock, including when two servers start together.
  withTransaction(sqlite, "write", (db) => {
    db.exec(`CREATE TABLE IF NOT EXISTS __ledger_migrations (
      name TEXT PRIMARY KEY NOT NULL, checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    const applied = db.prepare("SELECT name, checksum FROM __ledger_migrations ORDER BY name").all();
    for (const [index, previous] of applied.entries()) {
      const current = plan[index];
      if (!current || current.name !== previous.name) {
        throw new Error(`迁移历史不匹配：${previous.name}；请使用对应版本或恢复升级前备份`);
      }
      if (current.checksum !== previous.checksum) throw new Error(`已执行的数据库迁移被修改：${current.name}`);
    }

    const record = db.prepare("INSERT INTO __ledger_migrations (name, checksum) VALUES (?, ?)");
    for (const migration of plan.slice(applied.length)) {
      db.exec(migration.sql.replaceAll("--> statement-breakpoint", ""));
      record.run(migration.name, migration.checksum);
    }
  });
}
