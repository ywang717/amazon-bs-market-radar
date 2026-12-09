import { Suspense } from "react";
import type { Metadata } from "next";
import AnalysisClient from "./AnalysisClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "智能报告中心", description: "在证据优先工作区查看市场判断、卖家情报、历史归档和证据限制。", alternates: { canonical: "/analysis" } };

export default function Page() {
  return <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>}><AnalysisClient /></Suspense>;
}
