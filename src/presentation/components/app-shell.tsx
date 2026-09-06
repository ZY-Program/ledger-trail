"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Settings2, BarChart3, ArrowLeftRight, BookOpenCheck, FileUp, ShieldCheck, type LucideIcon } from "lucide-react";

const navigation: { href: string; label: string; shortLabel?: string; icon: LucideIcon }[] = [
  { href: "/", label: "总览", icon: LayoutDashboard },
  { href: "/import", label: "导入", icon: FileUp },
  { href: "/reviews", label: "待复核", icon: BookOpenCheck },
  { href: "/transactions", label: "流水", icon: ArrowLeftRight },
  { href: "/statistics", label: "统计", icon: BarChart3 },
  { href: "/settings", label: "账户与规则", shortLabel: "设置", icon: Settings2 },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="主导航">
        <Link href="/" className="brand" aria-label="清账总览">
          <span className="brand-mark"><ShieldCheck size={20} strokeWidth={2.2} /></span>
          <span>
            <strong>清账</strong>
            <small>本地账本</small>
          </span>
        </Link>
        <nav className="side-nav">
          {navigation.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={isActive(pathname, href) ? "page" : undefined} className={isActive(pathname, href) ? "active" : undefined}>
              <Icon size={18} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="privacy-note">
          <span className="privacy-dot" />
          <span>数据仅保存在本机</span>
        </div>
      </aside>

      <header className="mobile-header">
        <Link href="/" className="brand" aria-label="清账总览">
          <span className="brand-mark"><ShieldCheck size={18} /></span>
          <strong>清账</strong>
        </Link>
        <span className="local-state"><span className="privacy-dot" /> 本地模式</span>
      </header>

      <main className="main-content">{children}</main>

      <nav className="mobile-nav" aria-label="移动端主导航">
        {navigation.map(({ href, label, shortLabel, icon: Icon }) => (
          <Link key={href} href={href} aria-current={isActive(pathname, href) ? "page" : undefined} className={isActive(pathname, href) ? "active" : undefined}>
            <Icon size={19} />
            <span>{shortLabel ?? label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
