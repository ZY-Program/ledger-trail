"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FileUp,
  FolderOpen,
  Info,
  RotateCcw,
  Trash2,
  UploadCloud,
} from "lucide-react";

import { Badge, ErrorState, PageHeader, sourceLabel } from "@/presentation/components/ui";
import styles from "@/presentation/components/workspace.module.css";
import { apiRequest, useApi } from "@/presentation/client/use-api";
import type { ImportExclusionSummary, ImportPreviewResponse } from "@/domain/ledger/contracts";
import type { ImportRecovery } from "@/domain/ledger/import-results";
import { formatMoney } from "@/domain/ledger/money";

interface AccountOption {
  id: number;
  name: string;
  kind?: string;
  accountHint?: string;
  source?: string | null;
  isArchived?: boolean;
}

type AccountsPayload = AccountOption[] | { items: AccountOption[] };

interface ImportCommitResult {
  batchId: number | null;
  status: "committed";
  insertedRows: number;
  updatedRows: number;
  duplicateRows: number;
  rejectedRows: number;
  excludedRows: number;
  exclusions: ImportExclusionSummary[];
  reconciliation: {
    generated: number;
    pending: number;
    autoConfirmed: number;
  };
}

function humanSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fileKey(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

type ResumeHint = { id: string; mappings: Record<string, string> };
const RESUME_KEY = "billing.import.preview";

function saveHint(hint?: ResumeHint) {
  try {
    if (hint) sessionStorage.setItem(RESUME_KEY, JSON.stringify(hint));
    else sessionStorage.removeItem(RESUME_KEY);
  } catch { /* The current tab can still operate if storage is disabled. */ }
}

function readHint(): ResumeHint | undefined {
  try {
    const value = sessionStorage.getItem(RESUME_KEY);
    return value ? JSON.parse(value) as ResumeHint : undefined;
  } catch { return undefined; }
}

export default function ImportPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportCommitResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const accountsQuery = useApi<AccountsPayload>("/api/accounts");
  const accounts = (Array.isArray(accountsQuery.data) ? accountsQuery.data : accountsQuery.data?.items ?? [])
    .filter(account => !account.isArchived);

  useEffect(() => {
    const saved = readHint();
    if (!saved?.id) return;
    const controller = new AbortController();
    setBusy("preview");
    apiRequest<ImportRecovery>(`/api/imports/preview?id=${encodeURIComponent(saved.id)}`, { signal: controller.signal })
      .then(state => {
        if (controller.signal.aborted) return;
        if (state.state === "pending") { setPreview(state.preview); setMappings(saved.mappings ?? {}); }
        else { setResult(state.result); setPreview(null); }
      })
      .catch(reason => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "无法恢复导入预览");
      })
      .finally(() => { if (!controller.signal.aborted) setBusy(null); });
    return () => controller.abort();
  }, []);

  const addFiles = (incoming: File[]) => {
    if (busy) return;
    saveHint();
    const accepted = incoming.filter((file) => /\.(csv|txt|xlsx)$/i.test(file.name));
    setFiles((current) => {
      const seen = new Set(current.map(fileKey));
      return [...current, ...accepted.filter((file) => !seen.has(fileKey(file)))];
    });
    setPreview(null);
    setResult(null);
    setError(accepted.length === 0 && incoming.length ? "没有找到可导入的 CSV、TXT 或 XLSX 文件。" : null);
  };

  const totals = useMemo(() => {
    if (!preview) return { valid: 0, rejected: 0, excluded: 0, duplicate: 0 };
    return preview.files.reduce((sum, file) => ({
      valid: sum.valid + file.validRows,
      rejected: sum.rejected + file.rejectedRows,
      excluded: sum.excluded + file.excludedRows,
      duplicate: sum.duplicate + (file.duplicateFile ? 1 : 0),
    }), { valid: 0, rejected: 0, excluded: 0, duplicate: 0 });
  }, [preview]);
  const excludedDailyIncome = result?.exclusions.find((item) => item.code === "alipay_yuebao_daily_income")?.count ?? 0;

  const runPreview = async () => {
    if (!files.length) return;
    setBusy("preview");
    setError(null);
    try {
      const form = new FormData();
      files.forEach((file) => form.append("files", file, file.webkitRelativePath || file.name));
      const response = await apiRequest<ImportPreviewResponse>("/api/imports/preview", {
        method: "POST",
        body: form,
      });
      setPreview(response);
      const suggested: Record<string, string> = {};
      response.files.forEach((file) => {
        const matches = accounts.filter(account => file.accountHint && account.source === file.source && account.accountHint === file.accountHint);
        if (matches.length === 1) suggested[file.token] = String(matches[0].id);
      });
      setMappings(suggested);
      saveHint({ id: response.previewId, mappings: suggested });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "账单预览失败");
    } finally {
      setBusy(null);
    }
  };

  const commit = async () => {
    if (!preview) return;
    saveHint({ id: preview.previewId, mappings });
    setBusy("commit");
    setError(null);
    try {
      const accountMappings = Object.fromEntries(
        Object.entries(mappings)
          .filter(([, value]) => value)
          .map(([token, value]) => [token, Number(value)]),
      );
      const response = await apiRequest<ImportCommitResult>("/api/imports/commit", {
        method: "POST",
        body: JSON.stringify({ previewId: preview.previewId, accountMappings }),
      });
      setResult(response);
      setPreview(null);
      setFiles([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "提交导入失败");
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    saveHint();
    setFiles([]);
    setPreview(null);
    setExpanded({});
    setMappings({});
    setResult(null);
    setError(null);
    if (fileInput.current) fileInput.current.value = "";
    if (folderInput.current) folderInput.current.value = "";
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="导入中心"
        title="导入账单"
        description="本机暂存预览 30 分钟；确认后按内容归档原件、写入流水并自动对账。"
        actions={files.length || preview || result || error ? (
          <button className="button secondary" type="button" onClick={reset} disabled={Boolean(busy)}>
            <RotateCcw size={16} /> 重新开始
          </button>
        ) : undefined}
      />

      {error ? (
        <div style={{ marginBottom: 15 }}>
          <ErrorState message={error} onRetry={preview ? commit : files.length ? runPreview : undefined} />
        </div>
      ) : null}

      {result ? (
        <section className={styles.successBand}>
          <CheckCircle2 size={23} />
          <div>
            <h2>账单已保存并完成银行卡支付匹配</h2>
            <p>
              {result.batchId === null ? "本次文件均已导入，未创建新批次。" : `批次 #${result.batchId}：`}新增 {result.insertedRows} 笔，更新 {result.updatedRows} 笔，
              识别重复 {result.duplicateRows} 笔，拒绝 {result.rejectedRows} 行。
            </p>
            <p>
              余额宝每日收益检查：已剔除 {excludedDailyIncome} 笔；剔除项仅保留原始行证据，
              不生成标准流水。
            </p>
            <p>
              顺序匹配自动确认 {result.reconciliation.autoConfirmed} 组，待复核 {result.reconciliation.pending} 组。
            </p>
            <div className={styles.successActions}>
              <Link href="/reviews" className="button">前往待复核 <ChevronRight size={16} /></Link>
              <Link href="/transactions" className="button secondary">查看流水</Link>
            </div>
          </div>
        </section>
      ) : null}

      {!result && !preview ? (
        <>
          <section
            className={styles.dropZone}
            data-dragging={dragging}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (event.currentTarget === event.target) setDragging(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              addFiles(Array.from(event.dataTransfer.files));
            }}
          >
            <div>
              <span className={styles.dropIcon}><UploadCloud size={25} /></span>
              <h2>把账单文件或文件夹拖到这里</h2>
              <p>可一次选择多个平台和多个账期，系统会分别识别并预览。</p>
              <div className={styles.dropActions}>
                <button className="button" type="button" onClick={() => fileInput.current?.click()}>
                  <FileUp size={16} /> 选择文件
                </button>
                <button className="button secondary" type="button" onClick={() => folderInput.current?.click()}>
                  <FolderOpen size={16} /> 选择文件夹
                </button>
              </div>
              <span className={styles.formatHint}>支持微信、支付宝、建行、工行导出的 CSV / TXT / XLSX</span>
            </div>
          </section>
          <input
            ref={fileInput}
            className={styles.hiddenInput}
            type="file"
            accept=".csv,.txt,.xlsx"
            multiple
            onChange={(event) => addFiles(Array.from(event.target.files ?? []))}
          />
          <input
            ref={(node) => {
              folderInput.current = node;
              if (node) {
                node.setAttribute("webkitdirectory", "");
                node.setAttribute("directory", "");
              }
            }}
            className={styles.hiddenInput}
            type="file"
            accept=".csv,.txt,.xlsx"
            multiple
            onChange={(event) => addFiles(Array.from(event.target.files ?? []))}
          />

          {files.length ? (
            <section className={`surface ${styles.queue}`}>
              <div className={styles.queueHeader}>
                <h2>待预览文件（{files.length}）</h2>
                <button className="text-button" type="button" onClick={() => setFiles([])}>
                  <Trash2 size={14} /> 清空
                </button>
              </div>
              <div className={styles.queueList}>
                {files.map((file) => (
                  <div className={styles.queueItem} key={fileKey(file)}>
                    <span className={styles.fileIcon}><FileSpreadsheet size={18} /></span>
                    <div className={styles.fileInfo}>
                      <strong>{file.webkitRelativePath || file.name}</strong>
                      <span>{humanSize(file.size)} · {file.name.split(".").pop()?.toUpperCase()}</span>
                    </div>
                    <button
                      className="button ghost icon-only"
                      type="button"
                      title="移除文件"
                      aria-label={`移除 ${file.name}`}
                      onClick={() => setFiles((current) => current.filter((item) => fileKey(item) !== fileKey(file)))}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
              <div className={styles.commitBar}>
                <p>预览会在本机账本暂存文件和解析结果，不会新增正式流水。</p>
                <button className="button" type="button" disabled={busy !== null} onClick={runPreview}>
                  {busy === "preview" ? "正在解析…" : "生成导入预览"} <ChevronRight size={16} />
                </button>
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {preview ? (
        <section className="surface" style={{ overflow: "hidden" }}>
          <div className={styles.previewHeader}>
            <div>
              <h2>导入预览</h2>
              <span style={{ color: "#66706b", fontSize: 11 }}>预览编号 {preview.previewId}</span>
            </div>
            <Badge tone={preview.canCommit ? "success" : "danger"}>
              {preview.canCommit ? "可以提交" : "需要修正"}
            </Badge>
          </div>
          <div className={styles.previewSummary}>
            <div><span>文件</span><strong>{preview.files.length}</strong></div>
            <div><span>有效流水</span><strong>{totals.valid}</strong></div>
            <div><span>策略剔除</span><strong>{totals.excluded}</strong></div>
            <div><span>拒绝行</span><strong>{totals.rejected}</strong></div>
            <div><span>重复文件</span><strong>{totals.duplicate}</strong></div>
          </div>
          <div className={styles.previewFiles}>
            {preview.files.map((file) => (
              <article className={styles.previewFile} key={file.token}>
                <div className={styles.fileHeader}>
                  <div className={styles.fileTitle}>
                    <span className={styles.fileIcon}><FileSpreadsheet size={18} /></span>
                    <div>
                      <strong>{file.fileName}</strong>
                      <p>{humanSize(file.fileSize)} · {file.dateFrom || "未知日期"} 至 {file.dateTo || "未知日期"}</p>
                    </div>
                  </div>
                  <div className={styles.fileBadges}>
                    {file.source ? <Badge tone="info">{sourceLabel(file.source)}</Badge> : <Badge tone="danger">来源未识别</Badge>}
                    <Badge tone={file.rejectedRows ? "warning" : "success"}>
                      {file.validRows} 有效 / {file.rejectedRows} 拒绝
                    </Badge>
                    {file.excludedRows ? <Badge tone="info">{file.excludedRows} 策略剔除</Badge> : null}
                    {file.duplicateFile ? <Badge tone="warning">文件已导入</Badge> : null}
                  </div>
                </div>
                <div className={styles.mapping}>
                  <p>
                    账户提示：<strong>{file.accountHint || "未从账单中提取"}</strong><br />
                    {Object.entries(file.totals)
                      .map(([currencyCode, total]) => (
                        `${currencyCode} 收 ${formatMoney(total.incomeMinor, currencyCode)} / 支 ${formatMoney(total.expenseMinor, currencyCode)}`
                      ))
                      .join("；") || "无金额汇总"}
                  </p>
                  <label className="field">
                    <span>记入账户</span>
                    <select
                      value={mappings[file.token] ?? ""}
                      disabled={Boolean(busy)}
                      onChange={(event) => {
                        const next = { ...mappings, [file.token]: event.target.value };
                        setMappings(next);
                        saveHint({ id: preview.previewId, mappings: next });
                      }}
                    >
                      <option value="">使用识别结果 / 稍后设置</option>
                      {accounts.map((account) => (
                        <option value={account.id} key={account.id}>
                          {account.name}{account.accountHint ? ` · ${account.accountHint}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {file.exclusions.map((exclusion) => (
                  <div className={styles.exclusionNotice} key={exclusion.code}>
                    <Info size={14} />
                    <span>
                      {exclusion.label}：本文件识别并剔除 {exclusion.count} 行。{exclusion.message}
                    </span>
                  </div>
                ))}
                {file.issues.length ? (
                  <ul className={styles.issues}>
                    {file.issues.slice(0, 6).map((issue, index) => (
                      <li className={styles.issue} data-severity={issue.severity} key={`${issue.rowNumber}-${index}`}>
                        <AlertTriangle size={13} />
                        <span>{issue.rowNumber ? `第 ${issue.rowNumber} 行：` : ""}{issue.message}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {file.sample.length ? (
                  <>
                    <button
                      className={`text-button ${styles.sampleToggle}`}
                      type="button"
                      onClick={() => setExpanded((current) => ({ ...current, [file.token]: !current[file.token] }))}
                    >
                      {expanded[file.token] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      {expanded[file.token] ? "收起" : "查看"}样例流水
                    </button>
                    {expanded[file.token] ? (
                      <div className={styles.sample}>
                        <div className="table-wrap">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>时间</th>
                                <th>交易对象</th>
                                <th>原始类型</th>
                                <th>支付方式</th>
                                <th style={{ textAlign: "right" }}>金额</th>
                              </tr>
                            </thead>
                            <tbody>
                              {file.sample.slice(0, 5).map((row) => (
                                <tr key={row.rowHash}>
                                  <td>{row.occurredAt}</td>
                                  <td>
                                    <span className="table-primary">{row.counterparty || row.description}</span>
                                    <span className="table-secondary">
                                      {row.externalId || row.merchantOrderId || "无交易号"}
                                    </span>
                                  </td>
                                  <td>{row.statementType || "—"}</td>
                                  <td>{row.paymentMethod || "—"}</td>
                                  <td style={{ textAlign: "right" }}>
                                    <span className={`amount ${row.flowDirection}`}>
                                      {formatMoney(row.amountMinor, row.currency)}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </article>
            ))}
          </div>
          <div className={styles.commitBar}>
            <p>
              {preview.canCommit
                ? "提交后保存原始证据并自动对账；重复文件不会重复记账。"
                : "存在无法识别的关键表头或账户，请更换文件后重新预览。"}
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="button secondary" type="button" disabled={Boolean(busy)} onClick={() => { saveHint(); setPreview(null); }}>返回选文件</button>
              <button className="button" type="button" disabled={!preview.canCommit || busy !== null} onClick={commit}>
                {busy === "commit" ? "正在写入…" : "确认并导入"} <CheckCircle2 size={16} />
              </button>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
