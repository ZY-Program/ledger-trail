import Link from "next/link";
import { Home } from "lucide-react";
import { EmptyState, PageHeader } from "@/presentation/components/ui";

export default function NotFound() {
  return <div className="page"><PageHeader title="页面不存在" description="请求的账本页面可能已经移动。" /><div className="surface"><EmptyState title="没有找到这个页面" description="返回账本总览继续操作。" action={<Link className="button" href="/"><Home size={16} /> 返回总览</Link>} /></div></div>;
}
