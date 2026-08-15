"use client";

import type { EChartsOption } from "echarts";
import { useEffect, useRef } from "react";

export function EChart({ option, height = 300, ariaLabel }: { option: EChartsOption; height?: number; ariaLabel: string }) {
  const elementRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    void import("echarts").then((echarts) => {
      if (disposed || !elementRef.current) return;
      const chart = echarts.init(elementRef.current, undefined, { renderer: "canvas" });
      chart.setOption(option, true);
      const resize = () => chart.resize();
      const observer = new ResizeObserver(resize);
      observer.observe(elementRef.current);
      cleanup = () => {
        observer.disconnect();
        chart.dispose();
      };
    });
    return () => {
      disposed = true;
      cleanup();
    };
  }, [option]);

  return <div ref={elementRef} className="chart" style={{ height }} role="img" aria-label={ariaLabel} />;
}
