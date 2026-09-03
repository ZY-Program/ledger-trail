import type { DatabaseSync } from "node:sqlite";

export function readAccounts(sqlite: DatabaseSync): unknown[] {
  return (sqlite
    .prepare(
      `SELECT id, name, kind, source, institution, account_hint AS accountHint, currency,
              is_default AS isDefault, is_archived AS isArchived,
              created_at AS createdAt, updated_at AS updatedAt
       FROM accounts ORDER BY is_archived, id`,
    )
    .all() as Array<Record<string, unknown>>).map((row) => ({
      ...row,
      isDefault: Boolean(row.isDefault),
      isArchived: Boolean(row.isArchived),
    }));
}

export function insertAccount(sqlite: DatabaseSync, input: {
  name: string;
  kind: "asset" | "liability";
  source?: string | null;
  institution?: string | null;
  accountHint?: string | null;
  currency?: string;
  isDefault?: boolean;
}): unknown {
  const id = Number(
    sqlite
      .prepare(
        `INSERT INTO accounts (name, kind, source, institution, account_hint, currency, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.name,
        input.kind,
        input.source ?? null,
        input.institution ?? null,
        input.accountHint ?? null,
        input.currency ?? "CNY",
        input.isDefault ? 1 : 0,
      ).lastInsertRowid,
  );
  return sqlite.prepare("SELECT * FROM accounts WHERE id = ?").get(id);
}

export function editAccount(sqlite: DatabaseSync, input: {
  id: number;
  name?: string;
  kind?: "asset" | "liability";
  institution?: string | null;
  accountHint?: string | null;
  currency?: string;
  isDefault?: boolean;
  isArchived?: boolean;
}): unknown {
  const existing = sqlite.prepare("SELECT id FROM accounts WHERE id = ?").get(input.id);
  if (!existing) {
    return undefined;
  }
  const assignments: string[] = [];
  const values: Array<string | number | null> = [];
  const assign = (column: string, value: string | number | null | undefined) => {
    if (value === undefined) return;
    assignments.push(`${column} = ?`);
    values.push(value);
  };
  assign("name", input.name);
  assign("kind", input.kind);
  assign("institution", input.institution);
  assign("account_hint", input.accountHint);
  assign("currency", input.currency);
  assign("is_default", input.isDefault === undefined ? undefined : Number(input.isDefault));
  assign("is_archived", input.isArchived === undefined ? undefined : Number(input.isArchived));
  if (assignments.length) {
    assignments.push("updated_at = CURRENT_TIMESTAMP");
    sqlite.prepare(`UPDATE accounts SET ${assignments.join(", ")} WHERE id = ?`).run(...values, input.id);
  }
  return sqlite.prepare("SELECT * FROM accounts WHERE id = ?").get(input.id);
}

export function markAccountArchived(sqlite: DatabaseSync, id: number): boolean {
  const result = sqlite
    .prepare("UPDATE accounts SET is_archived = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
    .run(id);
  return Boolean(result.changes);
}
