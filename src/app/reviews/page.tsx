"use client";

import { readableIssue } from "@/presentation/client/review-issue";

import { useEffect, useState } from "react";
import { Check, CheckCircle2, CircleSlash2, EyeOff, Link2, RefreshCw, X } from "lucide-react";

import { Badge, EmptyState, ErrorState, LoadingState, PageHeader, SegmentedControl, formatSourceDateTime, sourceLabel } from "@/presentation/components/ui";
import styles from "@/presentation/components/workspace.module.css";
import { apiRequest, useApi } from "@/presentation/client/use-api";
import type { ReviewItem, ReviewKind, ReviewStatus, TransactionView } from "@/domain/ledger/contracts";
import { flowDisplayLabel } from "@/domain/ledger/flow-display";
import { formatMoney } from "@/domain/ledger/money";

type ReviewFilter = "pending" | "auto_confirmed" | "confirmed" | "rejected" | "ignored" | "all";
type ReviewKindFilter = ReviewKind | "all";
type DecisionAction = "confirm" | "reject" | "ignore";
interface ReviewsPayload { items: ReviewItem[]; }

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

function statusTone(status: ReviewStatus) {
  if (status === "auto_confirmed" || status === "confirmed") return "success" as const;
  if (status === "pending") return "warning" as const;
  if (status === "rejected") return "danger" as const;
  return "neutral" as const;
}

function reviewKindLabel(kind: ReviewKind) {
  if (kind === "investment_pair") return "理财";
  if (kind === "flow_pair") return "提现充值";
  return "银行卡支付";
}

function groupTitle(item: ReviewItem) {
  if (item.reviewKind !== "ordered" && item.flowPair) {
    const subject = reviewKindLabel(item.reviewKind);
    const issue = readableIssue(item.flowPair.issueMessage, item.flowPair.issueCode);
    if (issue) return issue;
    if (item.status === "auto_confirmed" || item.status === "confirmed") return "平台与银行卡双端记录已对应";
    if (item.status === "rejected") return `该${subject}对应关系已拒绝`;
    if (item.status === "ignored") return `该${subject}对应关系已忽略`;
  }
  const issueLabels: Record<NonNullable<ReviewItem["ordered"]["issueCode"]>, string> = {
    ambiguous_funding: "付款方式包含多张卡或无法分离的余额出资",
    ambiguous_bank_account: "找到多个机构和尾号相同的银行账户",
    missing_bank_record: "平台资金流多于银行通道流水",
    bank_only_record: "银行通道存在平台账单中没有的流水",
    order_conflict: "两侧金额相同，但原始顺序不同",
    sequence_mismatch: "两侧日序列同时存在缺失或不同金额",
    source_changed: "来源流水已更新，需要重新复核",
  };
  if (item.ordered.issueCode) return issueLabels[item.ordered.issueCode];
  if (item.status === "auto_confirmed" || item.status === "confirmed") return "平台支付与银行卡流水顺序一致";
  if (item.status === "rejected") return "该组匹配已拒绝";
  if (item.status === "ignored") return "该组匹配已忽略";
  return "核对平台支付与银行卡流水顺序";
}

function EvidenceCard({ item, side }: { item: TransactionView; side: "platform" | "bank" }) {
  return (
    <article className={styles.transactionEvidence}>
      <div className={styles.evidenceType}>
        <Badge tone={side === "platform" ? "info" : "neutral"}>{side === "platform" ? "支付平台记录" : "银行流水"}</Badge>
        <span style={{ color: "#66706b", fontSize: 11 }}>{formatSourceDateTime(item.occurredAt, item.source)}</span>
      </div>
      <h3>{item.counterparty || item.description || "未命名交易"}</h3>
      <strong className={styles.evidenceAmount}>
        {item.flowDirection === "in" ? "+" : item.flowDirection === "out" ? "−" : ""}
        {formatMoney(item.amountMinor, item.currency)}
      </strong>
      <dl className={styles.evidenceFields}>
        <div><dt>来源</dt><dd>{sourceLabel(item.source)}</dd></div>
        <div><dt>账户</dt><dd>{item.account || "未映射"}</dd></div>
        <div><dt>原始类型</dt><dd>{item.statementType || "—"}</dd></div>
        <div><dt>说明</dt><dd>{item.description || "—"}</dd></div>
        <div><dt>匹配状态</dt><dd>{statusLabel(item.reviewStatus)}</dd></div>
      </dl>
    </article>
  );
}

function OrderedGroupPanel({
  item,
  busy,
  onDecide,
}: {
  item: ReviewItem;
  busy: DecisionAction | "rerun" | null;
  onDecide: (action: DecisionAction) => void;
}) {
  const group = item.ordered;
  const issue = readableIssue(group.issueMessage, group.issueCode);
  const canDecide = item.status === "pending" || item.status === "auto_confirmed";
  const allocationByPlatform = new Map(
    group.allocations.map((allocation) => [allocation.platformTransactionId, allocation]),
  );
  const groupMeta = [
    group.bankAccount,
    group.date,
    group.currency,
    group.orientation === "descending" ? "银行文件倒序" : group.orientation === "ascending" ? "银行文件正序" : null,
  ].filter(Boolean).join(" · ");

  return (
    <div>
      <div className={styles.orderedIssue}>
        <div>
          <strong>{groupTitle(item)}</strong>
          <p>{issue || groupMeta}</p>
          {issue ? <p>{groupMeta}</p> : null}
        </div>
        <Badge tone={group.completeProposal ? "success" : "danger"}>
          {group.summary.matchedChargeCount}/{group.summary.platformChargeCount} 笔扣款
        </Badge>
      </div>

      <div className={styles.orderedSequence}>
        <section className={styles.orderedColumn}>
          <h3>平台资金流顺序</h3>
          <div className={styles.orderedList}>
            {group.platform.map((transaction, index) => {
              const allocation = allocationByPlatform.get(transaction.id);
              return (
                <div className={styles.orderedRow} data-failure={index === group.failurePlatformSequence} key={transaction.id}>
                  <div className={styles.orderedRowMeta}>
                    <span>#{index + 1}</span>
                    <strong>{allocation ? `对应银行 #${allocation.bankSequence + 1}` : "尚未对应"}</strong>
                  </div>
                  <EvidenceCard item={transaction} side="platform" />
                </div>
              );
            })}
            {!group.platform.length ? <p className={styles.reviewCount}>当天没有符合银行卡支付条件的平台记录</p> : null}
          </div>
        </section>

        <div className={styles.pairLink}><Link2 size={19} /></div>

        <section className={styles.orderedColumn}>
          <h3>当日银行通道顺序</h3>
          <div className={styles.orderedList}>
            {group.bank.map((transaction, index) => (
              <div className={styles.orderedRow} data-failure={index === group.failureBankSequence} key={transaction.id}>
                <div className={styles.orderedRowMeta}><span>#{index + 1}</span></div>
                <EvidenceCard item={transaction} side="bank" />
              </div>
            ))}
            {!group.bank.length ? <p className={styles.reviewCount}>当天没有银行通道流水</p> : null}
          </div>
        </section>
      </div>

      <div className={styles.evidenceChecks} aria-label="有序匹配依据">
        <span className={styles.check} data-matched="true"><Check size={13} /> 同一银行卡、同一天、同币种</span>
        <span className={styles.check} data-matched={group.completeProposal}>
          {group.completeProposal ? <Check size={13} /> : <X size={13} />}
          平台扣款顺序全部对应
        </span>
      </div>

      <div className={styles.secondaryActions}>
        <button className="button danger" type="button" disabled={busy !== null || !canDecide} onClick={() => onDecide("reject")}>
          <CircleSlash2 size={16} /> 拒绝整组
        </button>
        <button className="button" type="button" disabled={busy !== null || !canDecide || !group.completeProposal} onClick={() => onDecide("confirm")}>
          <CheckCircle2 size={16} /> 确认整组匹配
        </button>
        <button className="button ghost" type="button" disabled={busy !== null || !canDecide} onClick={() => onDecide("ignore")}>
          <EyeOff size={15} /> 忽略整组
        </button>
      </div>
    </div>
  );
}

function FlowPairPanel({
  item,
  busy,
  selectedBankId,
  onSelect,
  onDecide,
}: {
  item: ReviewItem;
  busy: DecisionAction | "rerun" | null;
  selectedBankId?: number;
  onSelect: (id: number) => void;
  onDecide: (action: DecisionAction, candidateBankTransactionId?: number) => void;
}) {
  const group = item.flowPair;
  if (!group) return null;
  const canDecide = item.status === "pending" || item.status === "auto_confirmed";
  const categoryLabel = flowDisplayLabel(group.flowKind);
  const categoryTone = group.flowKind === "withdrawal" || group.flowKind === "investment_out"
    ? "warning" as const
    : group.flowKind === "recharge" ? "success" as const : "info" as const;

  return (
    <div>
      <div className={styles.orderedIssue}>
        <div>
          <strong>{groupTitle(item)}</strong>
          <p>{group.date} · {group.currency} · {formatMoney(group.amountMinor, group.currency)}</p>
        </div>
        <Badge tone={categoryTone}>{categoryLabel}</Badge>
      </div>

      <div className={styles.flowPairEvidence}>
        <section className={styles.orderedColumn}>
          <h3>平台流水</h3>
          <EvidenceCard item={group.platform} side="platform" />
        </section>
        <div className={styles.pairLink}><Link2 size={19} /></div>
        <section className={styles.orderedColumn}>
          <div className={styles.candidateHeading}>
            <h3>银行卡候选</h3>
            <span>{group.candidates.length} 条</span>
          </div>
          <div className={styles.candidateList}>
            {group.candidates.map((candidate) => {
              const selected = selectedBankId === candidate.id;
              return (
                <label className={styles.candidateOption} data-selected={selected} key={candidate.id}>
                  <input
                    type="radio"
                    name={`flow-pair-${item.id}`}
                    value={candidate.id}
                    checked={selected}
                    disabled={!canDecide || busy !== null}
                    onChange={() => onSelect(candidate.id)}
                  />
                  <span className={styles.candidateMarker}>{selected ? <Check size={14} /> : null}</span>
                  <EvidenceCard item={candidate} side="bank" />
                </label>
              );
            })}
          </div>
        </section>
      </div>

      <div className={styles.evidenceChecks} aria-label="银行卡配对依据">
        <span className={styles.check} data-matched="true">
          <Check size={13} />
          {group.flowKind === "withdrawal" ? "同一天、同币种，到账差额不超过提现金额的 0.1%" : "同一天、同币种、同金额"}
        </span>
        <span className={styles.check} data-matched={Boolean(selectedBankId)}>
          {selectedBankId ? <Check size={13} /> : <X size={13} />}
          {selectedBankId ? "已选择银行卡流水" : "等待选择银行卡流水"}
        </span>
      </div>

      <div className={styles.secondaryActions}>
        <button className="button danger" type="button" disabled={busy !== null || !canDecide} onClick={() => onDecide("reject")}>
          <CircleSlash2 size={16} /> 拒绝对应
        </button>
        <button className="button" type="button" disabled={busy !== null || !canDecide || !selectedBankId} onClick={() => onDecide("confirm", selectedBankId)}>
          <CheckCircle2 size={16} /> 确认所选流水
        </button>
        <button className="button ghost" type="button" disabled={busy !== null || !canDecide} onClick={() => onDecide("ignore")}>
          <EyeOff size={15} /> 暂不处理
        </button>
      </div>
    </div>
  );
}

export default function ReviewsPage() {
  const [filter, setFilter] = useState<ReviewFilter>("pending");
  const [kindFilter, setKindFilter] = useState<ReviewKindFilter>("all");
  const [activeId, setActiveId] = useState<number | null>(null);
  const [selectedCandidates, setSelectedCandidates] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState<DecisionAction | "rerun" | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const reviews = useApi<ReviewsPayload>(`/api/reviews?status=${filter}&kind=${kindFilter}`);
  const items = reviews.data?.items ?? [];
  const active = items.find((item) => item.id === activeId) ?? items[0];
  const selectedBankId = active?.flowPair
    ? selectedCandidates[active.id] ?? active.flowPair.selectedBankTransactionId
    : undefined;

  useEffect(() => {
    if (items.length && !items.some((item) => item.id === activeId)) setActiveId(items[0].id);
    if (!items.length) setActiveId(null);
  }, [items, activeId]);

  const decide = async (action: DecisionAction, candidateBankTransactionId?: number) => {
    if (!active) return;
    setBusy(action);
    setNotice(null);
    try {
      await apiRequest(`/api/reviews/${active.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ action, reviewKind: active.reviewKind, candidateBankTransactionId }),
      });
      const subject = active.reviewKind === "ordered" ? "有序匹配组" : `${reviewKindLabel(active.reviewKind)}记录`;
      setNotice({
        text: action === "confirm"
          ? `${subject}已确认。`
          : action === "reject"
            ? `${subject}已拒绝，流水已恢复为独立分类。`
            : `${subject}已忽略，流水保持独立分类。`,
      });
      await reviews.reload();
    } catch (reason) {
      setNotice({ text: reason instanceof Error ? reason.message : "保存复核决定失败", error: true });
    } finally {
      setBusy(null);
    }
  };

  const rerun = async () => {
    setBusy("rerun");
    setNotice(null);
    try {
      await apiRequest("/api/reconciliation/run", { method: "POST", body: JSON.stringify({}) });
      setNotice({ text: "银行卡支付、提现充值与理财匹配已重新计算，人工决定保持不变。" });
      await reviews.reload();
    } catch (reason) {
      setNotice({ text: reason instanceof Error ? reason.message : "重新匹配失败", error: true });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="对账队列"
        title="待复核"
        description="集中处理银行卡支付顺序、提现充值与银行卡理财候选，对自动确认结果也保留完整证据。"
        actions={(
          <button className="button secondary" type="button" disabled={busy !== null} onClick={rerun}>
            <RefreshCw size={16} /> 重新匹配
          </button>
        )}
      />

      <div className={styles.reviewToolbar}>
        <div className={styles.reviewToolbarControls}>
          <SegmentedControl
            value={kindFilter}
            onChange={setKindFilter}
            label="复核类别"
            options={[
              { value: "all", label: "全部" },
              { value: "ordered", label: "银行卡支付" },
              { value: "flow_pair", label: "提现充值" },
              { value: "investment_pair", label: "理财" },
            ]}
          />
          <SegmentedControl
          value={filter}
          onChange={setFilter}
          label="复核状态"
          options={[
            { value: "pending", label: "待处理" },
            { value: "auto_confirmed", label: "自动确认" },
            { value: "confirmed", label: "已确认" },
            { value: "rejected", label: "已拒绝" },
            { value: "ignored", label: "已忽略" },
            { value: "all", label: "全部" },
          ]}
        />
        </div>
        <span className={styles.reviewCount}>当前 {items.length} 条复核记录</span>
      </div>

      {reviews.loading ? <LoadingState label="正在读取复核记录" /> : null}
      {reviews.error ? <ErrorState message={reviews.error} onRetry={reviews.reload} /> : null}
      {!reviews.loading && !reviews.error && items.length === 0 ? (
        <div className="surface">
          <EmptyState
            icon={CheckCircle2}
            title={filter === "pending" ? "待复核队列已清空" : "没有符合条件的记录"}
            description={filter === "pending" ? "当前没有需要人工决定的银行卡支付、提现充值或理财记录。" : "切换类别或状态查看其他记录。"}
          />
        </div>
      ) : null}

      {!reviews.loading && !reviews.error && active ? (
        <section className={`surface ${styles.reviewWorkspace}`}>
          <aside className={styles.reviewList} aria-label="复核记录列表">
            <div className={styles.reviewListHeader}>复核记录</div>
            {items.map((item) => (
              <button
                className={styles.reviewItem}
                data-active={item.id === active.id}
                type="button"
                key={item.id}
                onClick={() => setActiveId(item.id)}
              >
                <div className={styles.reviewItemTop}>
                  <strong>
                    {item.reviewKind !== "ordered" && item.flowPair
                      ? `${flowDisplayLabel(item.flowPair.flowKind)} · ${sourceLabel(item.flowPair.platform.source)}`
                      : `${item.ordered.bankAccount} ${item.ordered.date}`}
                  </strong>
                  <Badge tone={statusTone(item.status)}>{statusLabel(item.status)}</Badge>
                </div>
                <p>
                  {item.reviewKind !== "ordered" && item.flowPair
                    ? `${reviewKindLabel(item.reviewKind)} · 1 条平台流水 · ${item.flowPair.candidates.length} 条银行候选`
                    : `银行卡支付 · ${item.ordered.platform.length} 条平台证据 → ${item.ordered.bank.length} 条银行流水`}
                </p>
                <div className={styles.reviewItemMeta}>
                  <span>{item.ordered.date}</span>
                  <strong>{formatMoney(
                    item.flowPair?.amountMinor ?? item.ordered.platform.reduce((sum, row) => sum + row.amountMinor, 0),
                    item.ordered.currency,
                  )}</strong>
                </div>
              </button>
            ))}
          </aside>

          <div className={styles.reviewDetail}>
            <div className={styles.detailHeading}>
              <div>
                <h2>{active.reviewKind !== "ordered" ? `核对${reviewKindLabel(active.reviewKind)}候选` : "核对整组交易顺序"}</h2>
                <p>{active.reviewKind !== "ordered" ? `${reviewKindLabel(active.reviewKind)}记录` : "有序匹配组"} #{active.id} · {statusLabel(active.status)}</p>
              </div>
              <Badge tone={statusTone(active.status)}>{statusLabel(active.status)}</Badge>
            </div>
            {active.reviewKind !== "ordered" ? (
              <FlowPairPanel
                item={active}
                busy={busy}
                selectedBankId={selectedBankId}
                onSelect={(id) => setSelectedCandidates((current) => ({ ...current, [active.id]: id }))}
                onDecide={(action, candidateId) => void decide(action, candidateId)}
              />
            ) : (
              <OrderedGroupPanel item={active} busy={busy} onDecide={(action) => void decide(action)} />
            )}
          </div>
        </section>
      ) : null}

      {notice ? (
        <div className={`toast ${notice.error ? "error" : ""}`} role="status">
          {notice.error ? <X size={18} /> : <CheckCircle2 size={18} />}
          <p>{notice.text}</p>
        </div>
      ) : null}
    </div>
  );
}
