"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, CornerDownRight, FilterX, Search } from "lucide-react";

import { Badge, EmptyState, ErrorState, LoadingState, PageHeader, formatSourceDateTime, sourceLabel } from "@/presentation/components/ui";
import styles from "@/presentation/components/workspace.module.css";
import { useApi } from "@/presentation/client/use-api";
import type { FlowDisplay, ReviewStatus, TransactionView } from "@/domain/ledger/contracts";
import { FLOW_DISPLAY_DEFINITIONS, flowDisplayLabel } from "@/domain/ledger/flow-display";
import { formatMoney } from "@/domain/ledger/money";

interface TransactionsPayload {
  items: TransactionView[];
  total: number;
  page: number;
  pageSize: number;
  pairedCount: number;
}

function statusTone(status: ReviewStatus) {
  if (status === "confirmed" || status === "auto_confirmed") return "success" as const;
  if (status === "pending" || status === "unmatched") return "warning" as const;
  if (status === "rejected") return "danger" as const;
  return "neutral" as const;
}

function statusLabel(status: ReviewStatus) {
  return {
    unmatched: "未匹配",
    pending: "待复核",
    auto_confirmed: "自动确认",
    confirmed: "已确认",
    rejected: "已拒绝",
    ignored: "已忽略",
  }[status];
}

function displayTone(display?: FlowDisplay) {
  return {
    withdrawal: "warning",
    recharge: "info",
    investment_in: "info",
    investment_out: "warning",
    transfer: "neutral",
    income: "success",
    expense: "danger",
  }[display ?? "transfer"] as "warning" | "info" | "neutral" | "success" | "danger";
}

function TransactionCells({ item, isCounterpart = false }: { item: TransactionView; isCounterpart?: boolean }) {
  return (
    <>
      <td>{formatSourceDateTime(item.occurredAt, item.source)}</td>
      <td>
        <span className="table-primary">{item.counterparty || item.description || "未命名交易"}</span>
        <span className="table-secondary">
          {isCounterpart ? "对应银行流水 · " : ""}{item.statementType || "原始类型未知"} · #{item.id}
        </span>
      </td>
      <td>
        <span className="table-primary">{sourceLabel(item.source)}</span>
        <span className="table-secondary">{item.account || "未映射"}</span>
      </td>
      <td><Badge tone={displayTone(item.flowDisplay)}>{flowDisplayLabel(item.flowDisplay)}</Badge></td>
      <td><Badge tone={statusTone(item.reviewStatus)}>{statusLabel(item.reviewStatus)}</Badge></td>
      <td style={{ textAlign: "right" }}>
        <span className={`amount ${item.flowDirection}`}>
          {item.flowDirection === "in" ? "+" : item.flowDirection === "out" ? "−" : ""}
          {formatMoney(item.amountMinor, item.currency)}
        </span>
      </td>
    </>
  );
}

export default function TransactionsPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [source, setSource] = useState("");
  const [reviewStatus, setReviewStatus] = useState("");
  const [flowDisplay, setFlowDisplay] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set());

  const url = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (source) params.set("source", source);
    if (reviewStatus) params.set("reviewStatus", reviewStatus);
    if (flowDisplay) params.set("flowDisplay", flowDisplay);
    if (query.trim()) params.set("q", query.trim());
    return `/api/transactions?${params}`;
  }, [from, to, source, reviewStatus, flowDisplay, query, page, pageSize]);

  const transactions = useApi<TransactionsPayload>(url);
  const items = transactions.data?.items ?? [];
  const total = transactions.data?.total ?? 0;
  const responsePageSize = transactions.data?.pageSize ?? pageSize;
  const pairedCount = transactions.data?.pairedCount ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / responsePageSize));

  const resetFilters = () => {
    setFrom("");
    setTo("");
    setSource("");
    setReviewStatus("");
    setFlowDisplay("");
    setPage(1);
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="原始明细"
        title="流水"
        description="逐条查看导入的原始账单记录、资金路径类别与银行卡支付匹配状态。"
      />

      <section className="surface" style={{ overflow: "hidden" }}>
        <div className={styles.toolbar}>
          <div className={styles.toolbarGroup}>
            <label className={styles.compactField}>
              <span>开始日期</span>
              <input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
            </label>
            <label className={styles.compactField}>
              <span>结束日期</span>
              <input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
            </label>
            <label className={styles.compactField}>
              <span>来源平台</span>
              <select value={source} onChange={(event) => { setSource(event.target.value); setPage(1); }}>
                <option value="">全部来源</option>
                <option value="wechat">微信</option>
                <option value="alipay">支付宝</option>
                <option value="ccb_debit">建设银行</option>
                <option value="icbc_debit">工行借记卡</option>
                <option value="icbc_credit_unionpay">工行银联信用卡</option>
                <option value="icbc_credit_visa">工行 VISA</option>
              </select>
            </label>
            <label className={styles.compactField}>
              <span>流水类别</span>
              <select value={flowDisplay} onChange={(event) => { setFlowDisplay(event.target.value); setPage(1); }}>
                <option value="">全部类别</option>
                {FLOW_DISPLAY_DEFINITIONS.map((definition) => (
                  <option key={definition.value} value={definition.value}>{definition.label}</option>
                ))}
                <option value="uncategorized">未分类</option>
              </select>
            </label>
            <label className={styles.compactField}>
              <span>匹配状态</span>
              <select value={reviewStatus} onChange={(event) => { setReviewStatus(event.target.value); setPage(1); }}>
                <option value="">全部状态</option>
                <option value="unmatched">未匹配</option>
                <option value="pending">待复核</option>
                <option value="auto_confirmed">自动确认</option>
                <option value="confirmed">已确认</option>
                <option value="rejected">已拒绝</option>
                <option value="ignored">已忽略</option>
              </select>
            </label>
            <button className="button secondary icon-only" type="button" title="清除筛选条件" aria-label="清除筛选条件" onClick={resetFilters}>
              <FilterX size={16} />
            </button>
          </div>
          <div className={styles.toolbarGroup}>
            <label className={["search-field", styles.compactField, styles.compactSearch].join(" ")}>
              <span>搜索</span>
              <Search size={14} />
              <input
                type="search"
                placeholder="交易对方、说明或原始类型"
                value={query}
                onChange={(event) => { setQuery(event.target.value); setPage(1); }}
              />
            </label>
          </div>
        </div>

        {transactions.loading ? <LoadingState label="正在筛选原始流水" /> : null}
        {transactions.error ? <div style={{ padding: 15 }}><ErrorState message={transactions.error} onRetry={transactions.reload} /></div> : null}
        {!transactions.loading && !transactions.error ? (
          <div className={styles.resultSummary}>
            共 {total} 笔展示流水；{pairedCount} 笔可展开对应银行流水；当前页 {items.length} 笔。
          </div>
        ) : null}
        {!transactions.loading && !transactions.error && items.length === 0 ? (
          <EmptyState title="没有符合条件的流水" description="调整日期或筛选条件，或者先导入新的账单。" />
        ) : null}

        {items.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th className={styles.transactionExpandCell} aria-label="对应银行流水" />
                  <th>发生时间</th>
                  <th>原始交易</th>
                  <th>来源 / 账户</th>
                  <th>流水类别</th>
                  <th>匹配状态</th>
                  <th style={{ textAlign: "right" }}>金额</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const expanded = expandedIds.has(item.id);
                  return (
                    <Fragment key={item.id}>
                      <tr data-expanded={expanded || undefined}>
                        <td className={styles.transactionExpandCell}>
                          {item.bankCounterpart ? (
                            <button
                              className={styles.transactionExpand}
                              type="button"
                              title={expanded ? "收起对应银行流水" : "展开对应银行流水"}
                              aria-label={expanded ? "收起对应银行流水" : "展开对应银行流水"}
                              aria-expanded={expanded}
                              onClick={() => setExpandedIds((current) => {
                                const next = new Set(current);
                                if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
                                return next;
                              })}
                            >
                              {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </button>
                          ) : null}
                        </td>
                        <TransactionCells item={item} />
                      </tr>
                      {expanded && item.bankCounterpart ? (
                        <tr className={styles.transactionCounterpartRow}>
                          <td className={styles.transactionExpandCell}><CornerDownRight size={15} /></td>
                          <TransactionCells item={item.bankCounterpart} isCounterpart />
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {total > 0 ? (
          <div className={styles.pagination}>
            <div className={styles.paginationMeta}>
              <span>第 {page} / {pageCount} 页</span>
              <label className={styles.pageSizeControl}>
                <span>每页</span>
                <select
                  aria-label="每页展示条数"
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                  }}
                >
                  <option value={30}>30</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
                <span>条</span>
              </label>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button className="button secondary icon-only" type="button" aria-label="上一页" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
                <ChevronLeft size={16} />
              </button>
              <button className="button secondary icon-only" type="button" aria-label="下一页" disabled={page >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
