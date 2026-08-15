"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(url, { ...init, headers, cache: "no-store" });
  const body = await response.json().catch(() => null) as
    | { error?: string | { message?: string }; message?: string }
    | null;
  if (!response.ok) {
    const nested = typeof body?.error === "object" ? body.error.message : undefined;
    const message = typeof body?.error === "string" ? body.error : nested ?? body?.message;
    throw new ApiError(message || `请求失败（${response.status}）`, response.status);
  }
  return body as T;
}

export function useApi<T>(url: string | null, initialData?: T) {
  const [data, setData] = useState<T | undefined>(initialData);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(url));
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    if (!url) return;
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const next = await apiRequest<T>(url);
      if (requestId.current === id) setData(next);
    } catch (reason) {
      if (requestId.current === id) {
        setError(reason instanceof Error ? reason.message : "读取失败");
      }
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    void reload();
    return () => { requestId.current += 1; };
  }, [reload]);

  return { data, setData, error, loading, reload };
}
