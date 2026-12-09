"use client";

import type { Metadata } from "next";
import { loadLiveDashboard, type DashboardView } from "@/lib/live-dashboard-data";
import { createClientDashboardStore, loadClientDashboardData } from "@/lib/client-store";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { buildAnalyticalCategory, buildProductRows } from "@/lib/ui-intelligence";
import { WorkspaceShell } from "../components/WorkspaceShell";
import { EvidenceRail } from "../components/EvidenceRail";
import { ActionDock } from "../components/ActionDock";
import { ProductBrowser } from "./ProductBrowser";
import { DashboardDataNotices } from "../components/DashboardDataNotices";
import { marketContextLabels, resolvePageMarketContext } from "@/lib/market-context";
import { EmptyState } from "../components/EmptyState";


export default function ProductsClient() {
  const searchParams = useSearchParams();
  const query = Object.fromEntries(searchParams.entries());
  const { context } = resolvePageMarketContext("products", query);
  const labels = marketContextLabels(context);
  const requestedDate = typeof query.date === "string" ? query.date : undefined;
  const [data, setData] = useState<DashboardView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setFailed(false);
    loadClientDashboardData()
      .then((payload) => loadLiveDashboard({ store: createClientDashboardStore(payload), marketDate: requestedDate }))
      .then((view) => { if (!cancelled) setData(view); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [requestedDate]);
  if (failed) return <section className="sectionBlock"><EmptyState description="数据加载失败，请刷新重试。" /></section>;
  if (!data) return <section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>;
  const rawCategory = data.overviewCategoryRows.find((row) => row.key === context.category)!;
  const category = buildAnalyticalCategory(rawCategory, data.productMetadata, context);
  const rows = buildProductRows({ observations: category.observations, comparison: category.comparison, metadata: data.productMetadata, history: category.history });

  return <WorkspaceShell className="productsWorkspace" context={context} marketDate={rawCategory.marketDate} validMarketDates={rawCategory.validMarketDates} page="products" eyebrow="产品表现" title="产品" description={`搜索和分析 ${labels.category} · ${labels.segment} 中的产品表现。`}
    evidence={<EvidenceRail items={[{ label: "当前市场日", value: rawCategory.marketDate }, { label: "可验证商品", value: category.observations.length }, { label: "完整市场日", value: category.history?.length ?? 0 }, { label: "7D 趋势", value: category.history && category.history.length >= 8 ? "可用" : "积累中", tone: category.history && category.history.length >= 8 ? "good" : "warning" }]} />}
    actions={<ActionDock><a href={`/rankings?date=${rawCategory.marketDate}&category=${context.category}&segment=${context.segment}`}>查看榜单 →</a><a href={`/market?date=${rawCategory.marketDate}&category=${context.category}&segment=${context.segment}`}>查看趋势 →</a></ActionDock>}
  >
    <DashboardDataNotices source={data.source} metadataAvailable={data.metadataAvailable} />
    <ProductBrowser rows={rows} context={context} marketDate={rawCategory.marketDate} emptyReason={category.observations.length ? undefined : "当前市场没有可验证的完整榜单数据；这不是筛选无结果，请查看数据状态。"} />
  </WorkspaceShell>;
}
