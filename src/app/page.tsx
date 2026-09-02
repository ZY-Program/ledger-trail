"use client";

import type { EChartsOption } from "echarts";
import { ArrowRight, BookOpenCheck, CircleDollarSign, FileUp, Landmark, ReceiptText, WalletCards } from "lucide-react";
import Link from "next/link";

import { EChart } from "@/presentation/components/echart";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader, formatDateTime, sourceLabel } from "@/presentation/components/ui";
import { useApi } from "@/presentation/client/use-api";
import type { StatisticsResponse, TransactionView } from "@/domain/ledger/contracts";
import { formatMoney } from "@/domain/ledger/money";

interface TransactionsPayload {
  items: TransactionView[];
  total: number;
}

function reviewTone(status: TransactionView["reviewStatus"]) {
  if (status === "confirmed" || status === "auto_confirmed") return "success" as const;
  if (status === "pending") return "warning" as const;
  if (status === "rejected") return "danger" as const;
  return "neutral" as const;
}

function reviewLabel(status: TransactionView["reviewStatus"]) {
  return {
    unmatched: "未匹配",
    pending: "待复核",
    auto_confirmed: "自动确认",
    confirmed: "已确认",
    rejected: "已拒绝",
    ignored: "已忽略",
  }[status];
}

export default function DashboardPage() {
  const stats = useApi<StatisticsResponse>("/api/statistics");
  const transactions = useApi<TransactionsPayload>("/api/transactions?pageSize=6");
  const recent = transactions.data?.items ?? [];
  const hasData = Boolean(stats.data && (stats.data?.reconciliation.coverageEligibleCount || recent.length));

  const trendOption: EChartsOption = {
    animationDuration: 450,
    color: ["#147858", "#b54532"],
    tooltip: { trigger: "axis", valueFormatter: (value) => formatMoney(Number(value)) },
    legend: { right: 0, top: 0, itemWidth: 10, itemHeight: 8, textStyle: { color: "#66706b", fontSize: 11 } },
    grid: { left: 8, right: 8, top: 38, bottom: 4, containLabel: true },
    xAxis: { type: "category", data: stats.data?.ledger.trend.map((item) => item.period) ?? [], boundaryGap: false, axisLine: { lineStyle: { color: "#dfe4df" } }, axisTick: { show: false }, axisLabel: { color: "#77817c", fontSize: 10 } },
    yAxis: { type: "value", axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { color: "#edf0ed" } }, axisLabel: { color: "#77817c", fontSize: 10, formatter: (value: number) => `${Math.round(value / 10000)}百` } },
    series: [
      { name: "收入", type: "line", smooth: true, showSymbol: false, data: stats.data?.ledger.trend.map((item) => item.incomeMinor) ?? [], lineStyle: { width: 2 } },
      { name: "支出", type: "line", smooth: true, showSymbol: false, data: stats.data?.ledger.trend.map((item) => item.expenseMinor) ?? [], lineStyle: { width: 2 } },
    ],
  };

  return (
    <div className="page dashboard-page">
      <PageHeader eyebrow="账本工作台" title="资金全貌" description="基于已导入流水展示净收支、资金活动和银行卡支付对账完整度；已确认关联会自动去除银行侧重复证据。" actions={<Link href="/import" className="button"><FileUp size={16} /><span className="hide-mobile">导入账单</span></Link>} />

      {stats.loading ? <LoadingState label="正在汇总账本" /> : null}
      {stats.error ? <ErrorState message={stats.error} onRetry={stats.reload} /> : null}

      {!stats.loading && !stats.error && !hasData ? (
        <div className="surface">
          <EmptyState icon={ReceiptText} title="从一份账单开始" description="导入微信、支付宝或银行卡账单后，系统会保留原始证据，并核对绑定银行卡支付。" action={<Link className="button" href="/import"><FileUp size={16} /> 导入第一批账单</Link>} />
        </div>
      ) : null}

      {!stats.loading && !stats.error && stats.data && hasData ? (
        <>
          <section className="metrics" aria-label="账本关键指标">
            <div className="metric"><span className="metric-label"><CircleDollarSign size={15} /> 本期结余</span><strong className={`metric-value ${stats.data.ledger.balanceMinor >= 0 ? "positive" : "negative"}`}>{formatMoney(stats.data.ledger.balanceMinor, stats.data.ledger.currency)}</strong><span className="metric-meta">已分类流水净流入</span></div>
            <div className="metric"><span className="metric-label"><Landmark size={15} /> 收入</span><strong className="metric-value positive">{formatMoney(stats.data.ledger.incomeMinor, stats.data.ledger.currency)}</strong><span className="metric-meta">已分类外部流入</span></div>
            <div className="metric"><span className="metric-label"><WalletCards size={15} /> 支出</span><strong className="metric-value">{formatMoney(stats.data.ledger.expenseMinor, stats.data.ledger.currency)}</strong><span className="metric-meta">已扣除退款</span></div>
            <div className="metric"><span className="metric-label"><BookOpenCheck size={15} /> 待匹配</span><strong className="metric-value">{stats.data.reconciliation.pendingCount}</strong><span className="metric-meta">{stats.data.reconciliation.pendingReviewGroupCount} 个待复核对账组</span></div>
          </section>

          <section className="grid-2">
            <div className="surface panel">
              <div className="panel-title"><h2>收支趋势</h2><Link href="/statistics" className="text-button">查看统计 <ArrowRight size={14} /></Link></div>
              {stats.data.ledger.trend.length ? <EChart option={trendOption} height={280} ariaLabel="收入与支出趋势图" /> : <p className="muted-placeholder">复式统计暂时没有数据。</p>}
            </div>
            <div className="surface panel">
              <div className="panel-title"><h2>数据完整度</h2><span>{stats.data.reconciliation.pendingCount} 笔未匹配平台银行卡流水</span></div>
              <div className="coverage-row"><span>银行卡支付覆盖率</span><strong>{(stats.data.reconciliation.coverage * 100).toFixed(1)}%</strong></div>
              <div className="progress-track"><span style={{ width: `${Math.max(0, Math.min(100, stats.data.reconciliation.coverage * 100))}%` }} /></div>
              <div className="coverage-meta">
                <div><span>未匹配金额</span><strong>{formatMoney(stats.data.reconciliation.unmatchedMinor, stats.data.ledger.currency)}</strong></div>
                <div><span>待复核日组</span><Link href="/reviews" className="text-button">{stats.data.reconciliation.pendingReviewGroupCount} 个 <ArrowRight size={13} /></Link></div>
                <div><span>统计口径</span><Badge tone="success">平台银行卡支付</Badge></div>
              </div>
            </div>
          </section>

          <section className="surface recent-section">
            <div className="panel-title recent-title"><div><h2>最近流水</h2><p>按发生时间展示最新导入记录</p></div><Link href="/transactions" className="text-button">全部流水 <ArrowRight size={14} /></Link></div>
            {transactions.loading ? <LoadingState /> : null}
            {transactions.error ? <ErrorState message={transactions.error} onRetry={transactions.reload} /> : null}
            {!transactions.loading && !transactions.error && recent.length === 0 ? <p className="muted-placeholder">暂无流水。</p> : null}
            {recent.length ? (
              <div className="table-wrap"><table className="data-table"><thead><tr><th>时间</th><th>来源</th><th>交易对象</th><th>账户</th><th>状态</th><th style={{ textAlign: "right" }}>金额</th></tr></thead><tbody>
                {recent.map((item) => <tr key={item.id}><td>{formatDateTime(item.occurredAt)}</td><td><Badge>{sourceLabel(item.source)}</Badge></td><td><span className="table-primary">{item.counterparty || item.description || "未命名交易"}</span><span className="table-secondary">{item.statementType}</span></td><td>{item.account || "—"}</td><td><Badge tone={reviewTone(item.reviewStatus)}>{reviewLabel(item.reviewStatus)}</Badge></td><td style={{ textAlign: "right" }}><span className={`amount ${item.flowDirection}`}>{item.flowDirection === "in" ? "+" : item.flowDirection === "out" ? "−" : ""}{formatMoney(item.amountMinor, item.currency)}</span></td></tr>)}
              </tbody></table></div>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  );
}
