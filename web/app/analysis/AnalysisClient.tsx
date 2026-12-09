"use client";

import type { Metadata } from "next";
import Link from "next/link";
import { SellerIntelligenceCenter, parseAnalysisSearchParams } from "./SellerIntelligenceCenter";
import { AnalysisCenter } from "./AnalysisCenter";
import { WorkspaceShell } from "../components/WorkspaceShell";
import { EvidenceRail } from "../components/EvidenceRail";
import { ActionDock } from "../components/ActionDock";
import { loadLiveDashboard, type DashboardView } from "@/lib/live-dashboard-data";
import { createClientDashboardStore, loadClientDashboardData } from "@/lib/client-store";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { marketContextLabels, resolvePageMarketContext, serializeMarketContext } from "@/lib/market-context";
import { EmptyState } from "../components/EmptyState";


export default function AnalysisClient() {
  const searchParams = useSearchParams();
  const resolvedSearchParams = Object.fromEntries(searchParams.entries());
  const { context } = resolvePageMarketContext("alerts", resolvedSearchParams);
  const labels = marketContextLabels(context);
  const state = { ...parseAnalysisSearchParams(resolvedSearchParams), categoryKey: context.category };
  const requestedDate = typeof resolvedSearchParams.date === "string" ? resolvedSearchParams.date : undefined;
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
  const category = data.overviewCategoryRows.find((row) => row.key === context.category)!;
  const sellerWorkspace = typeof resolvedSearchParams.workspace === "string" || Array.isArray(resolvedSearchParams.workspace);
  const modeHref = (params: Record<string, string> = {}) => `/analysis?${serializeMarketContext(context, { date: category.marketDate, ...params })}`;
  return (
    <WorkspaceShell className="analysisWorkspace" context={context} marketDate={category.marketDate} validMarketDates={category.validMarketDates} page="alerts" eyebrow="证据优先分析" title={sellerWorkspace ? "在线卖家情报中心" : "智能报告中心"} description={`${labels.category} · ${labels.segment}；${sellerWorkspace ? "经营预警、竞争观察与已验证归档统一展示，只输出公开可核查的描述性观察。" : "保留实时解读与历史智能报告，并提供卖家经营情报工作入口。"}`}
      evidence={<EvidenceRail items={[{ label: "市场日", value: category.marketDate }, { label: "完整市场日", value: category.history?.length ?? 0 }, { label: "工作区", value: sellerWorkspace ? "卖家情报" : "实时解读", tone: "good" }]} />}
      actions={<ActionDock><Link target="_top" prefetch={false} href={modeHref()}>实时解读 →</Link><Link target="_top" prefetch={false} href={modeHref({ workspace: "archive", profile: "seller_alert" })}>历史归档 →</Link></ActionDock>}
    >
      <nav className="tabs analysisCenterModeNav" aria-label="智能报告工作区">
        <Link target="_top" prefetch={false} aria-current={!sellerWorkspace ? "page" : undefined} className={!sellerWorkspace ? "active" : ""} href={modeHref()}>实时解读 / 历史归档</Link>
        <Link target="_top" prefetch={false} aria-current={sellerWorkspace && state.workspace === "seller_alert" ? "page" : undefined} className={sellerWorkspace && state.workspace === "seller_alert" ? "active" : ""} href={modeHref({ workspace: "seller_alert" })}>经营预警</Link>
        <Link target="_top" prefetch={false} aria-current={sellerWorkspace && state.workspace === "competition_strategy" ? "page" : undefined} className={sellerWorkspace && state.workspace === "competition_strategy" ? "active" : ""} href={modeHref({ workspace: "competition_strategy" })}>竞争观察</Link>
        <Link target="_top" prefetch={false} aria-current={sellerWorkspace && state.workspace === "archive" ? "page" : undefined} className={sellerWorkspace && state.workspace === "archive" ? "active" : ""} href={modeHref({ workspace: "archive", profile: "seller_alert" })}>卖家历史归档</Link>
      </nav>
      {sellerWorkspace ? <SellerIntelligenceCenter {...state} context={context} marketDate={category.marketDate} /> : <AnalysisCenter context={context} marketDate={category.marketDate} />}
    </WorkspaceShell>
  );
}
