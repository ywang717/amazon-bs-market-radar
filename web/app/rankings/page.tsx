import { Suspense } from "react";
import type { Metadata } from "next";
import RankingsClient from "./RankingsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Top30 榜单", description: "按市场日、分类和分群查看经过完整度校验的 Amazon 美国站 Top30 榜单。", alternates: { canonical: "/rankings" } };

export default function Page() {
  return <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>}><RankingsClient /></Suspense>;
}
