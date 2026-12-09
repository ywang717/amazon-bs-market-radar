import { Suspense } from "react";
import type { Metadata } from "next";
import MarketClient from "./MarketClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "市场状态", description: "查看 Amazon 美国站畅销榜的市场波动、区间趋势、榜单更替和品牌结构。", alternates: { canonical: "/market" } };

// Thin shell: the market workspace renders in the browser from /data/*.json.
export default function MarketPage() {
  return (
    <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>}>
      <MarketClient />
    </Suspense>
  );
}
