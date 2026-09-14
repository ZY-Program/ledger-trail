"use client";

import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Archive,
  BookOpen,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Landmark,
  PiggyBank,
  Plus,
  Save,
  Settings2,
  Tags,
  Trash2,
  TrendingDown,
  TrendingUp,
  WalletCards,
  X,
} from "lucide-react";

import { EmptyState, ErrorState, LoadingState, PageHeader, Badge } from "@/presentation/components/ui";
import styles from "@/presentation/components/workspace.module.css";
import { apiRequest, useApi } from "@/presentation/client/use-api";
import type { AccountKind, FlowDisplay, SourceKind } from "@/domain/ledger/contracts";

type Tab = "accounts" | "categories" | "rules" | "data";

interface Account {
  id: number;
  name: string;
  kind: AccountKind;
  source?: SourceKind;
  institution?: string;
  accountHint?: string;
  currency: string;
  isDefault?: boolean;
  isArchived?: boolean;
}

type ListPayload<T> = { items: T[] };
type FlowDisplayPayload = {
  items: Array<{ value: FlowDisplay; label: string; description: string; count: number }>;
  unclassifiedCount: number;
};

const sourceOptions: Array<{ value: SourceKind; label: string }> = [
  { value: "wechat", label: "微信" },
  { value: "alipay", label: "支付宝" },
  { value: "ccb_debit", label: "建设银行借记卡" },
  { value: "icbc_debit", label: "工商银行借记卡" },
  { value: "icbc_credit_unionpay", label: "工行银联信用卡" },
  { value: "icbc_credit_visa", label: "工行 VISA 信用卡" },
];

const displayIcons = {
  withdrawal: ArrowDownToLine,
  recharge: ArrowUpFromLine,
  investment_in: PiggyBank,
  investment_out: PiggyBank,
  transfer: ArrowLeftRight,
  income: TrendingUp,
  expense: TrendingDown,
} satisfies Record<FlowDisplay, typeof Tags>;

function accountKindLabel(kind: AccountKind) {
  return { asset: "资产", liability: "负债" }[kind];
}

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("accounts");
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [accountForm, setAccountForm] = useState({
    name: "",
    kind: "asset" as AccountKind,
    source: "" as SourceKind | "",
    accountHint: "",
    currency: "CNY",
  });
  const resetPolicy = useApi<{ allowed: boolean }>("/api/development/reset");
  const accounts = useApi<ListPayload<Account>>("/api/accounts");
  const flowDisplays = useApi<FlowDisplayPayload>("/api/flow-displays");

  const mutate = async (url: string, init: RequestInit, success: string, reload: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest(url, init);
      setNotice({ text: success });
      await reload();
    } catch (reason) {
      setNotice({ text: reason instanceof Error ? reason.message : "操作失败", error: true });
    } finally {
      setBusy(false);
    }
  };

  const createAccount = async () => {
    if (!accountForm.name.trim()) return;
    await mutate(
      "/api/accounts",
      {
        method: "POST",
        body: JSON.stringify({
          ...accountForm,
          name: accountForm.name.trim(),
          source: accountForm.source || undefined,
          institution: sourceOptions.find((item) => item.value === accountForm.source)?.label,
          accountHint: accountForm.accountHint || undefined,
        }),
      },
      "账户已创建。",
      accounts.reload,
    );
    setAccountForm({ name: "", kind: "asset", source: "", accountHint: "", currency: "CNY" });
  };

  const exportData = async (format: "json" | "csv") => {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/export?format=${format}`);
      if (!response.ok) throw new Error("导出接口暂时不可用");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `billing-analyzer-${new Date().toISOString().slice(0, 10)}.${format === "json" ? "json" : "zip"}`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice({ text: "导出文件已生成。" });
    } catch (reason) {
      setNotice({ text: reason instanceof Error ? reason.message : "导出失败", error: true });
    } finally {
      setBusy(false);
    }
  };

  const clearDatabase = async () => {
    const confirmed = window.confirm(
      "确定清空本地数据库吗？原始流水、匹配结果、账户和审计日志会从账本删除；归档原文件保留在本机，不自动删除。清空后只恢复默认现金账户，此操作无法撤销。",
    );
    if (!confirmed) return;

    setBusy(true);
    setNotice(null);
    try {
      await apiRequest("/api/development/reset", {
        method: "POST",
        body: JSON.stringify({ confirmation: "CLEAR_LEDGER" }),
      });
      await accounts.reload();
      setNotice({ text: "数据库已清空，并已恢复默认现金账户。" });
    } catch (reason) {
      setNotice({ text: reason instanceof Error ? reason.message : "清空数据库失败", error: true });
    } finally {
      setBusy(false);
    }
  };

  const nav = [
    { id: "accounts" as const, label: "账户", icon: Landmark },
    { id: "categories" as const, label: "流水类别", icon: Tags },
    { id: "rules" as const, label: "分类规则", icon: Settings2 },
    { id: "data" as const, label: "备份与导出", icon: DatabaseBackup },
  ];

  return (
    <div className="page">
      <PageHeader
        eyebrow="账本配置"
        title="账户与流水类别"
        description="管理导入来源对应的资金账户、七类资金路径与本地数据。"
      />

      <section className={`surface ${styles.settingsLayout}`}>
        <nav className={styles.settingsNav} aria-label="设置导航">
          {nav.map(({ id, label, icon: Icon }) => (
            <button type="button" key={id} data-active={tab === id} onClick={() => setTab(id)}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </nav>

        <div className={styles.settingsContent}>
          {tab === "accounts" ? (
            <>
              <div className={styles.settingsHeading}>
                <div>
                  <h2>资金账户</h2>
                  <p>银行卡、信用卡和平台余额可作为独立账户，用于保存账单来源及未来的复式记账。</p>
                </div>
                <Badge>{accounts.data?.items.length ?? 0} 个</Badge>
              </div>

              <div className={styles.inlineForm}>
                <label className="field">
                  <span>账户名称</span>
                  <input
                    placeholder="例如：建行工资卡"
                    value={accountForm.name}
                    onChange={(event) => setAccountForm((current) => ({ ...current, name: event.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>账户类型</span>
                  <select
                    value={accountForm.kind}
                    onChange={(event) => setAccountForm((current) => ({ ...current, kind: event.target.value as AccountKind }))}
                  >
                    <option value="asset">资产</option>
                    <option value="liability">负债</option>
                  </select>
                </label>
                <label className="field">
                  <span>账单来源</span>
                  <select
                    value={accountForm.source}
                    onChange={(event) => setAccountForm((current) => ({ ...current, source: event.target.value as SourceKind | "" }))}
                  >
                    <option value="">手工账户</option>
                    {sourceOptions.map((item) => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                </label>
                <button className="button" type="button" disabled={busy || !accountForm.name.trim()} onClick={createAccount}>
                  <Plus size={16} /> 添加
                </button>
              </div>

              {accounts.loading ? <LoadingState /> : null}
              {accounts.error ? <ErrorState message={accounts.error} onRetry={accounts.reload} /> : null}
              {!accounts.loading && !accounts.error && !accounts.data?.items.length ? (
                <EmptyState
                  icon={WalletCards}
                  title="尚未配置账户"
                  description="导入账单时也可以根据账单中的账户提示自动创建或映射账户。"
                />
              ) : null}

              <div className={styles.accountList}>
                {accounts.data?.items.map((account) => (
                  <div className={styles.accountRow} key={account.id}>
                    <div className={styles.accountMain}>
                      <span className={styles.accountSymbol}>
                        {account.kind === "liability" ? <BookOpen size={17} /> : <WalletCards size={17} />}
                      </span>
                      <div>
                        <strong>{account.name}</strong>
                        <span>
                          {account.institution || "手工账户"}
                          {account.accountHint ? ` · ${account.accountHint}` : ""}
                        </span>
                      </div>
                    </div>
                    <label className={styles.accountKindControl}>
                      <span>账户类型 · {account.currency}</span>
                      <select
                        aria-label="账户类型"
                        value={account.kind}
                        disabled={busy}
                        onChange={(event) => void mutate(
                          "/api/accounts",
                          { method: "PATCH", body: JSON.stringify({ id: account.id, kind: event.target.value as AccountKind }) },
                          "账户类型已更新。",
                          accounts.reload,
                        )}
                      >
                        <option value="asset">{accountKindLabel("asset")}</option>
                        <option value="liability">{accountKindLabel("liability")}</option>
                      </select>
                    </label>
                    <Badge tone={account.isArchived ? "neutral" : "success"}>
                      {account.isArchived ? "已归档" : account.isDefault ? "默认" : "使用中"}
                    </Badge>
                    <button
                      className="button ghost icon-only"
                      type="button"
                      title={account.isArchived ? "恢复账户" : "归档账户"}
                      aria-label={account.isArchived ? "恢复账户" : "归档账户"}
                      disabled={busy}
                      onClick={() => void mutate(
                        "/api/accounts",
                        { method: "PATCH", body: JSON.stringify({ id: account.id, isArchived: !account.isArchived }) },
                        account.isArchived ? "账户已恢复。" : "账户已归档。",
                        accounts.reload,
                      )}
                    >
                      <Archive size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          {tab === "categories" ? (
            <>
              <div className={styles.settingsHeading}>
                <div>
                  <h2>流水类别</h2>
                  <p>按资金起点和终点归纳已导入流水。</p>
                </div>
                <Tags size={20} color="#147858" />
              </div>
              {flowDisplays.loading ? <LoadingState label="正在汇总流水类别" /> : null}
              {flowDisplays.error ? <ErrorState message={flowDisplays.error} onRetry={flowDisplays.reload} /> : null}
              {flowDisplays.data ? (
                <>
                  <div className={styles.accountList}>
                    {flowDisplays.data.items.map((display) => {
                      const Icon = displayIcons[display.value];
                      return (
                        <div className={styles.accountRow} key={display.value}>
                          <div className={styles.accountMain}>
                            <span className={styles.accountSymbol}><Icon size={17} /></span>
                            <div><strong>{display.label}</strong><span>{display.description}</span></div>
                          </div>
                          <span>{display.description}</span>
                          <Badge>固定类别</Badge>
                          <strong>{display.count} 笔</strong>
                        </div>
                      );
                    })}
                  </div>
                  {flowDisplays.data.unclassifiedCount ? (
                    <div className="state-error" style={{ marginTop: 22, color: "#805247" }}>
                      <Tags size={20} />
                      <div>
                        <strong>{flowDisplays.data.unclassifiedCount} 笔流水暂未分类</strong>
                        <p>中性、失败或证据不足的记录不会被强制归类。</p>
                      </div>
                    </div>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}

          {tab === "rules" ? (
            <EmptyState
              icon={Settings2}
              title="自动分类规则"
              description="分类依据账单原始字段与配对证据自动计算。请在“流水类别”查看规则说明与数量；当前版本不提供自定义规则或商户别名。"
            />
          ) : null}

          {tab === "data" ? (
            <>
              <div className={styles.settingsHeading}>
                <div>
                  <h2>备份与导出</h2>
                  <p>所有导出均在本机生成，不会上传账单或账户信息。</p>
                </div>
                <DatabaseBackup size={20} color="#147858" />
              </div>
              <div className={styles.accountList}>
                <div className={styles.accountRow}>
                  <div className={styles.accountMain}>
                    <span className={styles.accountSymbol}><Save size={17} /></span>
                    <div><strong>完整数据备份</strong><span>账户、导入证据、原始流水、顺序匹配与审计日志</span></div>
                  </div>
                  <span>JSON 归档</span>
                  <Badge tone="success">推荐</Badge>
                  <button className="button secondary" type="button" disabled={busy} onClick={() => void exportData("json")}>
                    <Download size={15} /> 导出
                  </button>
                </div>
                <div className={styles.accountRow}>
                  <div className={styles.accountMain}>
                    <span className={styles.accountSymbol}><Download size={17} /></span>
                    <div><strong>表格数据导出</strong><span>原始流水、顺序匹配与复式分录，适合二次分析</span></div>
                  </div>
                  <span>CSV 压缩包</span>
                  <Badge>通用</Badge>
                  <button className="button secondary" type="button" disabled={busy} onClick={() => void exportData("csv")}>
                    <Download size={15} /> 导出
                  </button>
                </div>
                <div className={styles.accountRow}>
                  <div className={styles.accountMain}>
                    <span className={styles.accountSymbol}><Trash2 size={17} /></span>
                    <div><strong>清空本地数据库</strong><span>清空账本业务数据；归档原件保留，生产模式不可用</span></div>
                  </div>
                  <span>重新初始化</span>
                  <Badge tone="danger">仅限开发环境</Badge>
                  <button className="button danger" type="button" disabled={busy || !resetPolicy.data?.allowed} onClick={clearDatabase}>
                    <Trash2 size={15} /> 清空
                  </button>
                </div>
              </div>
              <div className="state-error" style={{ marginTop: 22, color: "#805247" }}>
                <DatabaseBackup size={20} />
                <div>
                  <strong>定期备份运行数据目录</strong>
                  <p>本地模式不会自动上传或同步。更换电脑前，请先导出完整数据备份。</p>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </section>

      {notice ? (
        <div className={`toast ${notice.error ? "error" : ""}`} role="status">
          {notice.error ? <X size={18} /> : <CheckCircle2 size={18} />}
          <p>{notice.text}</p>
        </div>
      ) : null}
    </div>
  );
}
