import { afterEach, expect, it, vi } from "vitest";
import { resetAllowed, resetLedgerDatabase } from "@/application/accounts/reset";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";

afterEach(() => { vi.unstubAllEnvs(); cleanupTestLedgers(); });

it("denies every production reset even when the opt-in flag is set", () => {
  expect(resetAllowed({ NODE_ENV: "production", LEDGER_ALLOW_RESET: "1" })).toBe(false);
  expect(resetAllowed({ NODE_ENV: "development" })).toBe(false);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("LEDGER_ALLOW_RESET", "1");
  expect(() => resetLedgerDatabase(":memory:")).toThrow(/本地开发模式/);
});

it("clears atomically, rolls back failed clearing, and restores the default cash account", () => {
  const { sqlite, databasePath } = createTestLedger();
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("LEDGER_ALLOW_RESET", "1");
  sqlite.exec("INSERT INTO accounts(name,kind) VALUES ('未清空前','asset')");
  sqlite.exec("CREATE TRIGGER block_clear BEFORE DELETE ON accounts BEGIN SELECT raise(ABORT, 'do not clear'); END");
  expect(() => resetLedgerDatabase(databasePath)).toThrow(/do not clear/);
  expect(sqlite.prepare("SELECT count(*) AS n FROM accounts").get()).toEqual({ n: 2 });
  sqlite.exec("DROP TRIGGER block_clear");
  expect(resetLedgerDatabase(databasePath)).toMatchObject({ restoredAccounts: 1, retainedEvidence: true });
  expect(sqlite.prepare("SELECT name, kind FROM accounts").all()).toEqual([{ name: "现金", kind: "asset" }]);
});
