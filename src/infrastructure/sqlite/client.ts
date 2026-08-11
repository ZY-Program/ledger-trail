import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { drizzle } from "drizzle-orm/sqlite-proxy";

import { schema } from "./schema";
import { runMigrations } from "./migrations";
import { withTransaction } from "./unit-of-work";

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
  sqlite.exec("PRAGMA synchronous = FULL");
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
  return withTransaction(getNativeDb(options), "write", callback);
}

export function readSnapshot<T>(callback: (sqlite: DatabaseSync) => T, options: DatabaseOptions = {}): T {
  return withTransaction(getNativeDb(options), "read", callback);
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
