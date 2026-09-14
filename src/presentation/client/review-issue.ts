/** Older databases may contain literal question marks. Keep stored evidence untouched. */
export function readableIssue(message?: string, code?: string): string | undefined {
  if (message && !/^[?？\s]+$/.test(message)) return message;
  if (code === "source_changed") return "来源流水已更新，请重新复核。";
  if (code === "shared_candidate") return "多笔平台流水关联同一银行候选，请人工核实。";
  if (code === "ambiguous_candidates") return "存在多条可配对的银行流水，请选择实际对应的一条。";
  return undefined;
}
