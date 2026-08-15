import type { Metadata } from "next";
import { AppShell } from "@/presentation/components/app-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "清账 · 本地账本",
  description: "本地优先的自动对账与记账工具",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
