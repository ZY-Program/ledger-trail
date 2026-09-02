"use client";

import type { EChartsOption } from "echarts";
import { ArrowDownRight, ArrowUpRight, CircleDollarSign, RefreshCw, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { EChart } from "@/presentation/components/echart";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader, SegmentedControl } from "@/presentation/components/ui";
import styles from "@/presentation/components/workspace.module.css";
import { useApi } from "@/presentation/client/use-api";
import type { LedgerStatistics, StatisticsResponse } from "@/domain/ledger/contracts";
import { formatMoney } from "@/domain/ledger/money";

type RangePreset = "all" | "month" | "quarter" | "year" | "custom";

const CURRENCY_NAMES: Record<string, string> = {
  CNY: "人民币",
  USD: "美元",
  HKD: "港币",
  EUR: "欧元",
};

function isoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return [year, month, day].join("-");
}

function rangeFor(preset: RangePreset) {
  const now = new Date();
  if (preset === "all") return { from: "", to: "" };
  const from = new Date(now);
  if (preset === "month") from.setDate(1);
  if (preset === "quarter") from.setMonth(Math.floor(now.getMonth() / 3) * 3, 1);
  if (preset === "year") from.setMonth(0, 1);
  return { from: isoDate(from), to: isoDate(now) };
}

function sankeyDag(flows: LedgerStatistics["flows"]): LedgerStatistics["flows"] {
  const adjacency = new Map<string, Set<string>>();
  const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return [...(adjacency.get(from) ?? [])].some((next) => reaches(next, target, seen));
  };
  const result: LedgerStatistics["flows"] = [];
  for (const flow of [...flows].sort((left, right) => right.valueMinor - left.valueMinor)) {
    if (flow.source === flow.target || reaches(flow.target, flow.source)) continue;
    const targets = adjacency.get(flow.source) ?? new Set<string>();
    targets.add(flow.target);
    adjacency.set(flow.source, targets);
    result.push(flow);
  }
  return result;
}

function compactFlowLabel(value: string): string {
  const card = value.match(/^(工商银行借记卡|建设银行借记卡|工商银行银联信用卡)\((\d{4})\)$/);
  if (card) {
    const institution = {
      工商银行借记卡: "工行借记卡",
      建设银行借记卡: "建行借记卡",
      工商银行银联信用卡: "工行信用卡",
    }[card[1]];
    return institution + " · " + card[2];
  }
  if (/^微信\(.+\)$/.test(value)) return "微信";
  if (/^支付宝\(.+\)$/.test(value)) return "支付宝";
  return value;
}

export default function StatisticsPage() {
  const [preset, setPreset] = useState<RangePreset>("all");
  const initial = rangeFor("all");
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [currency, setCurrency] = useState("CNY");
  const [compactFlow, setCompactFlow] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 600px)");
    const update = () => setCompactFlow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const statisticsUrl = useMemo(() => {
    const query = new URLSearchParams({ currency });
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    return "/api/statistics?" + query.toString();
  }, [currency, from, to]);
  const stats = useApi<StatisticsResponse>(statisticsUrl);
  const coveragePercent = (stats.data?.reconciliation.coverage ?? 0) * 100;
  const currencyOptions = useMemo(
    () => Array.from(new Set([currency, "CNY", ...(stats.data?.availableCurrencies ?? [])])),
    [currency, stats.data?.availableCurrencies],
  );
  const allSankeyFlows = useMemo(
    () => sankeyDag(stats.data?.ledger.flows ?? []),
    [stats.data?.ledger.flows],
  );
  const sankeyFlows = useMemo(
    () => compactFlow ? allSankeyFlows.slice(0, 10) : allSankeyFlows,
    [allSankeyFlows, compactFlow],
  );

  const choosePreset = (value: RangePreset) => {
    setPreset(value);
    if (value !== "custom") {
      const range = rangeFor(value);
      setFrom(range.from);
      setTo(range.to);
    }
  };

  const trendOption = useMemo<EChartsOption>(() => ({
    color: ["#147858", "#b54532"],
    animationDuration: 450,
    tooltip: {
      trigger: "axis",
      valueFormatter: (value) => formatMoney(Number(value), currency),
    },
    legend: {
      right: 0,
      top: 0,
      itemWidth: 11,
      itemHeight: 8,
      textStyle: { color: "#66706b", fontSize: 11 },
    },
    grid: { left: 8, right: 8, top: 38, bottom: 3, containLabel: true },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: stats.data?.ledger.trend.map((item) => item.period) ?? [],
      axisLine: { lineStyle: { color: "#dfe4df" } },
      axisTick: { show: false },
      axisLabel: {
        color: "#75807a",
        fontSize: 10,
        formatter: (value: string) => (
          stats.data?.ledger.trendGranularity === "day" ? value.slice(5) : value
        ),
      },
    },
    yAxis: {
      type: "value",
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: "#edf0ed" } },
      axisLabel: {
        color: "#75807a",
        fontSize: 10,
        formatter: (value: number) => new Intl.NumberFormat("zh-CN", {
          notation: "compact",
          maximumFractionDigits: 1,
        }).format(value / 100),
      },
    },
    series: [
      {
        name: "收入",
        type: "line",
        data: stats.data?.ledger.trend.map((item) => item.incomeMinor) ?? [],
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 2 },
        areaStyle: { color: "rgba(20,120,88,.06)" },
      },
      {
        name: "净支出",
        type: "line",
        data: stats.data?.ledger.trend.map((item) => item.expenseMinor) ?? [],
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 2 },
      },
    ],
  }), [stats.data, currency]);

  const categoryOption = useMemo<EChartsOption>(() => ({
    color: ["#147858", "#d29543", "#367e96", "#b75a46", "#667c59", "#8d6f91", "#818b86", "#4f6f68"],
    animationDuration: 450,
    tooltip: {
      trigger: "item",
      formatter: (params: unknown) => {
        const item = params as {
          data: { name: string; value: number; count: number };
          percent: number;
        };
        return item.data.name + "<br/>" +
          formatMoney(item.data.value, currency) + " · " + item.percent + "%<br/>" +
          item.data.count + " 笔";
      },
    },
    legend: {
      type: "scroll",
      orient: "vertical",
      right: 0,
      top: "center",
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: "#59635e", fontSize: 11 },
    },
    series: [{
      type: "pie",
      radius: ["48%", "72%"],
      center: ["36%", "52%"],
      avoidLabelOverlap: true,
      itemStyle: { borderColor: "#fff", borderWidth: 2 },
      label: { show: false },
      emphasis: { label: { show: true, fontSize: 12, fontWeight: "bold" } },
      data: stats.data?.ledger.categories.map((item) => ({
        name: item.name,
        value: item.amountMinor,
        count: item.count,
      })) ?? [],
    }],
    media: [{
      query: { maxWidth: 520 },
      option: {
        legend: {
          orient: "horizontal",
          left: "center",
          right: "auto",
          top: "auto",
          bottom: 0,
        },
        series: [{ center: ["50%", "42%"], radius: ["42%", "64%"] }],
      },
    }],
  }), [stats.data, currency]);

  const flowOption = useMemo<EChartsOption>(() => {
    const names = Array.from(new Set(sankeyFlows.flatMap((item) => [item.source, item.target])));
    const sources = new Set(sankeyFlows.map((item) => item.source));
    return {
      color: ["#147858", "#367e96", "#d29543", "#8d6f91", "#b75a46", "#667c59"],
      animationDuration: 500,
      tooltip: {
        trigger: "item",
        formatter: (params: unknown) => {
          const item = params as {
            dataType: string;
            data: { source?: string; target?: string; name?: string; value?: number; count?: number };
          };
          return item.dataType === "edge"
            ? item.data.source + " → " + item.data.target + "<br/>" +
              formatMoney(item.data.value ?? 0, currency) + " · " + (item.data.count ?? 0) + " 笔"
            : item.data.name ?? "";
        },
      },
      series: [{
        type: "sankey",
        left: 12,
        right: 12,
        top: 10,
        bottom: 10,
        nodeWidth: 14,
        nodeGap: 12,
        draggable: false,
        emphasis: { focus: "adjacency" },
        label: {
          color: "#3f4944",
          fontSize: 11,
          distance: 3,
          formatter: (params: { name: string }) => compactFlowLabel(params.name),
        },
        lineStyle: { color: "source", opacity: 0.3, curveness: 0.45 },
        data: names.map((name) => ({
          name,
          label: { position: sources.has(name) ? "right" : "left" },
        })),
        links: sankeyFlows.map((item) => ({
          source: item.source,
          target: item.target,
          value: item.valueMinor,
          count: item.count,
        })),
      }],
    };
  }, [sankeyFlows, currency]);

  const hasData = Boolean(stats.data && (
    stats.data.ledger.transactionCount ||
    stats.data.reconciliation.coverageEligibleCount
  ));
  const rangeLabel = from || to ? (from || "最早") + " 至 " + (to || "今天") : "全部时间";

  return (
    <div className="page">
      <PageHeader
        eyebrow="统计分析"
        title="收支与资金流向"
        description="基于已导入并分类的有效流水汇总；已确认的平台与银行证据会自动合并，内部资金迁移不会计入收支。"
      />

      <div className={styles.statControls}>
        <SegmentedControl
          value={preset}
          onChange={choosePreset}
          label="统计周期"
          options={[
            { value: "all", label: "全部" },
            { value: "month", label: "本月" },
            { value: "quarter", label: "本季度" },
            { value: "year", label: "本年" },
            { value: "custom", label: "自定义" },
          ]}
        />
        <div className={styles.statFilterGroup}>
          {preset === "custom" ? (
            <>
              <label className={styles.compactField}>
                <span>开始</span>
                <input
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(event) => setFrom(event.target.value)}
                />
              </label>
              <label className={styles.compactField}>
                <span>结束</span>
                <input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(event) => setTo(event.target.value)}
                />
              </label>
            </>
          ) : null}
          <label className={styles.compactField}>
            <span>币种</span>
            <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
              {currencyOptions.map((code) => (
                <option value={code} key={code}>{CURRENCY_NAMES[code] ?? code} {code}</option>
              ))}
            </select>
          </label>
          <button
            className="button secondary icon-only"
            type="button"
            title="刷新统计"
            aria-label="刷新统计"
            disabled={stats.loading}
            onClick={stats.reload}
          >
            <RefreshCw className={stats.loading ? "spin" : undefined} size={16} />
          </button>
        </div>
      </div>

      {stats.loading ? <LoadingState label="正在汇总有效流水" /> : null}
      {stats.error ? <ErrorState message={stats.error} onRetry={stats.reload} /> : null}
      {!stats.loading && !stats.error && !hasData ? (
        <div className="surface">
          <EmptyState
            title="当前周期没有可统计的流水"
            description="调整统计周期或币种，或者先导入账单并运行对账。"
          />
        </div>
      ) : null}

      {!stats.loading && !stats.error && stats.data && hasData ? (
        <>
          <section className="metrics" aria-label="统计概要">
            <div className="metric">
              <span className="metric-label"><ArrowUpRight size={15} /> 收入</span>
              <strong className="metric-value positive">{formatMoney(stats.data.ledger.incomeMinor, currency)}</strong>
              <span className="metric-meta">已分类的外部流入</span>
            </div>
            <div className="metric">
              <span className="metric-label"><ArrowDownRight size={15} /> 净支出</span>
              <strong className="metric-value">{formatMoney(stats.data.ledger.expenseMinor, currency)}</strong>
              <span className="metric-meta">已扣除 {formatMoney(stats.data.ledger.refundMinor, currency)} 退款</span>
            </div>
            <div className="metric">
              <span className="metric-label"><CircleDollarSign size={15} /> 净流入</span>
              <strong className={"metric-value " + (stats.data.ledger.balanceMinor >= 0 ? "positive" : "negative")}>
                {formatMoney(stats.data.ledger.balanceMinor, currency)}
              </strong>
              <span className="metric-meta">{stats.data.ledger.transactionCount} 笔有效资金活动</span>
            </div>
            <div className="metric">
              <span className="metric-label"><ShieldCheck size={15} /> 银行卡支付覆盖</span>
              <strong className="metric-value">{coveragePercent.toFixed(1)}%</strong>
              <span className="metric-meta">
                {stats.data.reconciliation.coverageMatchedCount}/{stats.data.reconciliation.coverageEligibleCount} 笔已关联银行流水
              </span>
            </div>
          </section>

          <section className={styles.statGrid}>
            <div className="surface panel">
              <div className="panel-title">
                <h2>收支趋势</h2>
                <span>{rangeLabel} · {stats.data.ledger.trendGranularity === "day" ? "按日" : "按月"}</span>
              </div>
              {stats.data.ledger.trend.length ? (
                <EChart option={trendOption} height={330} ariaLabel="按时间统计的收入与净支出趋势" />
              ) : <p className="muted-placeholder">当前周期没有外部收支。</p>}
            </div>
            <div className="surface panel">
              <div className="panel-title">
                <h2>资金活动类别</h2>
                <span>{stats.data.ledger.categories.length} 个类别</span>
              </div>
              {stats.data.ledger.categories.length ? (
                <EChart option={categoryOption} height={330} ariaLabel="资金活动类别占比图" />
              ) : <p className="muted-placeholder">当前周期没有可分类的资金活动。</p>}
            </div>
          </section>

          <section className={"surface panel " + styles.flowPanel}>
            <div className="panel-title">
              <div>
                <h2>账户资金流向</h2>
                <span>已确认配对自动去重，内部迁移保留实际方向</span>
              </div>
              <Badge tone="info">
                {compactFlow && allSankeyFlows.length > sankeyFlows.length
                  ? "主要 " + sankeyFlows.length + " 条"
                  : "Sankey · " + sankeyFlows.length + " 条"}
              </Badge>
            </div>
            {sankeyFlows.length ? (
              <EChart option={flowOption} height={360} ariaLabel="账户、外部收支与理财账户之间的资金流向图" />
            ) : <p className="muted-placeholder">当前周期没有可展示的账户流向。</p>}
          </section>

          <section className={"surface panel " + styles.integrityGrid}>
            <div>
              <div className="coverage-row">
                <span>银行卡支付覆盖率</span>
                <strong>{coveragePercent.toFixed(1)}%</strong>
              </div>
              <div className="progress-track">
                <span style={{ width: Math.min(100, Math.max(0, coveragePercent)) + "%" }} />
              </div>
              <p className={styles.coverageDescription}>
                仅统计微信、支付宝中明确使用银行卡支付的交易：已关联银行流水 {stats.data.reconciliation.coverageMatchedCount} 笔，
                共 {stats.data.reconciliation.coverageEligibleCount} 笔。未识别银行卡的余额等支付方式不进入分母。
              </p>
            </div>
            <div className={styles.integrityList}>
              <div className={styles.integrityItem}>
                <span>待复核对账组</span><strong>{stats.data.reconciliation.pendingReviewGroupCount} 个</strong>
              </div>
              <div className={styles.integrityItem}>
                <span>未匹配金额</span><strong>{formatMoney(stats.data.reconciliation.unmatchedMinor, currency)}</strong>
              </div>
              <div className={styles.integrityItem}>
                <span>统计币种</span><Badge tone="success">{currency} 独立汇总</Badge>
              </div>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
