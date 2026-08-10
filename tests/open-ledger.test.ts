import { afterEach, expect, it } from "vitest";
import { readLedgerOpening } from "@/application/open-ledger";
import { closeDatabase, getNativeDb } from "@/infrastructure/sqlite/client";

afterEach(() => closeDatabase());

it("initializes a local ledger and reads persisted accounts", () => {
  const before = readLedgerOpening(":memory:");
  expect(before.transactions).toBe(0);
  expect(before.accounts).toBeGreaterThan(0);
  getNativeDb({ path: ":memory:" }).exec("INSERT INTO accounts (name, kind) VALUES ('MVP test', 'asset')");
  expect(readLedgerOpening(":memory:")).toEqual({ accounts: before.accounts + 1, transactions: 0 });
});
