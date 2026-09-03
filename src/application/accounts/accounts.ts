import { readSnapshot, transaction } from "@/infrastructure/sqlite";
import { editAccount, insertAccount, markAccountArchived, readAccounts } from "@/infrastructure/sqlite/accounts/store";
import { ServiceError } from "@/application/errors";

const missing = () => new ServiceError("ACCOUNT_NOT_FOUND", "账户不存在", 404);

export function listAccounts() { return readSnapshot(readAccounts); }

export function createAccount(input: Parameters<typeof insertAccount>[1]) {
  return transaction(db => insertAccount(db, input));
}

export function updateAccount(input: Parameters<typeof editAccount>[1]) {
  return transaction(db => {
    const item = editAccount(db, input);
    if (!item) throw missing();
    return item;
  });
}

export function archiveAccount(id: number) {
  return transaction(db => { if (!markAccountArchived(db, id)) throw missing(); });
}
