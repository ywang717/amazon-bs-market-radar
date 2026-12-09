import { Suspense } from "react";
import type { Metadata } from "next";
import ReportsClient from "./ReportsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "市场报告归档", description: "阅读和下载经过数据质量校验的 Amazon 市场日报、周报和历史报告。", alternates: { canonical: "/reports" } };

export default function Page() {
  return <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>}><ReportsClient /></Suspense>;
}
