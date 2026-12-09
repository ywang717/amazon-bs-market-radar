import { Suspense } from "react";
import type { Metadata } from "next";
import ProductsClient from "./ProductsClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "产品列表", alternates: { canonical: "/products" } };

export default function Page() {
  return <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>}><ProductsClient /></Suspense>;
}
