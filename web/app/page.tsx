import { Suspense } from "react";
import type { Metadata } from "next";
import HomeClient from "./HomeClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "今日市场判断", alternates: { canonical: "/" } };

// Thin server shell: the dashboard itself renders in the browser from
// /data/*.json so the Worker stays inside the free plan's CPU budget.
export default function Home() {
  return (
    <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>}>
      <HomeClient />
    </Suspense>
  );
}
