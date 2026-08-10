import type { Metadata } from "next";

export const metadata: Metadata = { title: "清账 · 本地账本", description: "本地优先的账本与对账工具" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
