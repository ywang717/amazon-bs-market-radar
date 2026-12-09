import { Suspense } from "react";
import type { Metadata } from "next";
import BrandsClient from "./BrandsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "品牌结构", alternates: { canonical: "/brands" } };

export default function Page() {
  return <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>}><BrandsClient /></Suspense>;
}
