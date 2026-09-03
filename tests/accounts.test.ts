import { afterEach, expect, it } from "vitest";
import { archiveAccount, createAccount, listAccounts, updateAccount } from "@/application/accounts/accounts";
import { cleanupTestLedgers, createTestLedger, insertImportFile } from "./support/test-ledger";

afterEach(cleanupTestLedgers);

it("updates accounts, archives instead of deleting, and retains existing evidence references", () => {
  const { sqlite } = createTestLedger();
  const account = createAccount({ name: "合成账户", kind: "asset", source: "ccb_debit" }) as { id: number };
  insertImportFile(sqlite, { source: "ccb_debit", accountId: account.id });
  expect(updateAccount({ id: account.id, name: "已更名" })).toMatchObject({ id: account.id, name: "已更名" });
  archiveAccount(account.id);
  expect(listAccounts()).toEqual(expect.arrayContaining([expect.objectContaining({ id: account.id, isArchived: true })]));
  expect(sqlite.prepare("SELECT account_id FROM import_files WHERE account_id = ?").get(account.id)).toEqual({ account_id: account.id });
  expect(() => updateAccount({ id: 999999, name: "不存在" })).toThrow(/账户不存在/);
});
