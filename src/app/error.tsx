"use client";

import { useEffect } from "react";
import { ErrorState, PageHeader } from "@/presentation/components/ui";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <div className="page"><PageHeader title="页面出现问题" description="账本数据仍安全保存在本机，请重试当前操作。" /><ErrorState message={error.message} onRetry={reset} /></div>;
}
