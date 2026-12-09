import { Suspense } from "react";
import type { Metadata } from "next";
import InsightsClient from "./InsightsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "数据状态", description: "查看当前市场日、完整市场日、Top30 完整度和字段覆盖率。", alternates: { canonical: "/insights" } };

export default function Page() {
  return <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>}><InsightsClient /></Suspense>;
}
