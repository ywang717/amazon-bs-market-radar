"use client";

import type { Metadata } from "next";
import { loadLiveDashboard, type DashboardView } from "@/lib/live-dashboard-data";
import { createClientDashboardStore, loadClientDashboardData } from "@/lib/client-store";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { WorkspaceShell } from "../components/WorkspaceShell";
import { EvidenceRail } from "../components/EvidenceRail";
import { DashboardDataNotices } from "../components/DashboardDataNotices";
import { RankingExplorer } from "./RankingExplorer";
import { buildAnalyticalCategory, buildProductRows } from "@/lib/ui-intelligence";
import { marketContextLabels, resolvePageMarketContext } from "@/lib/market-context";
import { EmptyState } from "../components/EmptyState";


export default function RankingsClient() {
  const searchParams = useSearchParams();
  const query = Object.fromEntries(searchParams.entries());
  const { context } = resolvePageMarketContext("rankings", query);
  const labels = marketContextLabels(context);
  const requestedDate = typeof query.date === "string" ? query.date : undefined;
  const [data, setData] = useState<DashboardView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadClientDashboardData()
      .then((payload) => loadLiveDashboard({ store: createClientDashboardStore(payload), marketDate: requestedDate, preferLatestSnapshot: !requestedDate }))
      .then((view) => { if (!cancelled) setData(view); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);
  if (failed) return <section className="sectionBlock"><EmptyState description="数据加载失败，请刷新重试。" /></section>;
  if (!data) return <section className="sectionBlock"><p className="sourceNotice" role="status">正在加载市场数据…</p></section>;
  const rawCategory = data.overviewCategoryRows.find((row) => row.key === context.category)!;
  const category = buildAnalyticalCategory(rawCategory, data.productMetadata, context);
  return <WorkspaceShell className="rankingsWorkspace" context={context} marketDate={rawCategory.marketDate} validMarketDates={rawCategory.validMarketDates} page="rankings" eyebrow="Amazon 畅销榜" title="Top30 榜单" description={`${labels.category} · ${labels.segment}；“全部榜单”保留 Amazon 原始 Top30，细分分群仅显示已有可信分类的商品。`}
    evidence={<EvidenceRail items={[{ label: "市场日", value: rawCategory.marketDate }, { label: "当前样本", value: category.observations.length }, { label: "比较日", value: category.comparison.baselineDate ?? "不足", tone: category.comparison.baselineDate ? "good" : "warning" }]} />}
  >
    <DashboardDataNotices source={data.source} metadataAvailable={data.metadataAvailable} />
    <RankingExplorer context={context} group={{
      key: category.key,
      label: `${labels.category} · ${labels.segment}`,
      marketDate: rawCategory.marketDate,
      validMarketDates: rawCategory.validMarketDates,
      baselineDate: category.comparison.baselineDate ?? null,
      rows: buildProductRows({ observations: category.observations, comparison: category.comparison, metadata: data.productMetadata }),
    }} />
  </WorkspaceShell>;
}
