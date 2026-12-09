import { Suspense } from "react";
import type { Metadata } from "next";
import ProductDetailClient from "./ProductDetailClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "产品详情", alternates: { canonical: "/products" } };

// Thin shell: the detail workspace renders in the browser from /data/*.json.
export default function ProductPage() {
  return (
    <Suspense fallback={<section className="sectionBlock"><p className="sourceNotice" role="status">正在加载产品数据…</p></section>}>
      <ProductDetailClient />
    </Suspense>
  );
}
