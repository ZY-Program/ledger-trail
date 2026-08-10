import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { drizzle } from "drizzle-orm/sqlite-proxy";

import { schema } from "./schema";

export interface DatabaseOptions {
  path?: string;
  migrationsFolder?: string;
}

function resolveDatabasePath(databasePath?: string): string {
  const configured = databasePath ?? process.env.LEDGER_DATABASE_PATH ?? path.join(/* turbopackIgnore: true */ process.cwd(), "data", "ledger.db");
  return configured === ":memory:" ? configured : path.resolve(configured);
}

function configure(sqlite: DatabaseSync): void {
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec("PRAGMA busy_timeout = 5000");
  sqlite.exec("PRAGMA journal_mode = WAL");
  sqlite.exec("PRAGMA synchronous = NORMAL");
}

function runMigrations(sqlite: DatabaseSync, migrationsFolder: string): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS __ledger_migrations (
      name TEXT PRIMARY KEY NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  if (!existsSync(migrationsFolder)) {
    throw new Error(`数据库迁移目录不存在：${migrationsFolder}`);
  }

  const applied = sqlite.prepare("SELECT checksum FROM __ledger_migrations WHERE name = ?");
  const record = sqlite.prepare("INSERT INTO __ledger_migrations (name, checksum) VALUES (?, ?)");

  for (const fileName of readdirSync(migrationsFolder).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    const migration = readFileSync(path.join(migrationsFolder, fileName), "utf8");
    const checksum = createHash("sha256").update(migration).digest("hex");
    const existing = applied.get(fileName) as { checksum: string } | undefined;

    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(`已执行的数据库迁移被修改：${fileName}`);
      }
      continue;
    }

    sqlite.exec("BEGIN IMMEDIATE");
    try {
      sqlite.exec(migration.replaceAll("--> statement-breakpoint", ""));
      record.run(fileName, checksum);
      sqlite.exec("COMMIT");
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}

function createOrm(sqlite: DatabaseSync) {
  return drizzle(
    async (query, params, method) => {
      const statement = sqlite.prepare(query);
      if (method === "run") {
        statement.run(...(params as never[]));
        return { rows: [] };
      }

      const records = statement.all(...(params as never[])) as Array<Record<string, unknown>>;
      return { rows: records.map((record) => Object.values(record)) };
    },
    { schema },
  );
}

export type LedgerOrm = ReturnType<typeof createOrm>;

export interface DatabaseContext {
  path: string;
  sqlite: DatabaseSync;
  orm: LedgerOrm;
}

const contexts = new Map<string, DatabaseContext>();

export function initializeDatabase(options: DatabaseOptions = {}): DatabaseContext {
  const databasePath = resolveDatabasePath(options.path);
  const existing = contexts.get(databasePath);
  if (existing) return existing;

  if (databasePath !== ":memory:") mkdirSync(path.dirname(databasePath), { recursive: true });

  const sqlite = new DatabaseSync(databasePath);
  try {
    configure(sqlite);
    runMigrations(sqlite, path.resolve(options.migrationsFolder ?? path.join(/* turbopackIgnore: true */ process.cwd(), "drizzle")));
  } catch (error) {
    sqlite.close();
    throw error;
  }

  const context = { path: databasePath, sqlite, orm: createOrm(sqlite) };
  contexts.set(databasePath, context);
  return context;
}

export function getDatabase(options: DatabaseOptions = {}): DatabaseContext {
  return initializeDatabase(options);
}

export function getDb(options: DatabaseOptions = {}): LedgerOrm {
  return getDatabase(options).orm;
}

export function getNativeDb(options: DatabaseOptions = {}): DatabaseSync {
  return getDatabase(options).sqlite;
}

export function transaction<T>(callback: (sqlite: DatabaseSync) => T, options: DatabaseOptions = {}): T {
  const sqlite = getNativeDb(options);
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    const result = callback(sqlite);
    sqlite.exec("COMMIT");
    return result;
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}

export function closeDatabase(databasePath?: string): void {
  if (databasePath) {
    const key = resolveDatabasePath(databasePath);
    contexts.get(key)?.sqlite.close();
    contexts.delete(key);
    return;
  }

  for (const context of contexts.values()) context.sqlite.close();
  contexts.clear();
}
