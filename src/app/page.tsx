import { readLedgerOpening } from "@/application/open-ledger";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const ledger = readLedgerOpening();
  return <div className="page"><h1>清账 · 本地账本</h1><p>账本已打开，数据保留在本机。</p><dl>
    <dt>已建立账户</dt><dd>{ledger.accounts}</dd>
    <dt>原始流水</dt><dd>{ledger.transactions}</dd>
  </dl></div>;
}
