"use client";

import { loadLiveDashboard, type DashboardView } from "@/lib/live-dashboard-data";
import { createClientDashboardStore, loadClientDashboardData } from "@/lib/client-store";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { compareRankings } from "@/lib/analytics";
import { buildAnalyticalCategory, buildBrandMovement, buildBrandStructure, buildMarketSignals, buildMarketState, buildProductRows, buildWorthStudyingProducts, formatExactNumber, groupMarketSignals } from "@/lib/ui-intelligence";
import { ProductIdentity } from "./components/ProductIdentity";
import { RankDisplay } from "./components/RankDisplay";
import { EmptyState } from "./components/EmptyState";
import { WorkspaceShell } from "./components/WorkspaceShell";
import { DecisionHero } from "./components/DecisionHero";
import { TrendPanel } from "./components/TrendPanel";
import { EvidenceRail } from "./components/EvidenceRail";
import { ActionDock } from "./components/ActionDock";
import { SignalCard } from "./components/SignalCard";
import { DashboardDataNotices } from "./components/DashboardDataNotices";
import { marketContextLabels, resolvePageMarketContext, resolveSegmentForCategory, serializeMarketContext } from "@/lib/market-context";
import { ContextLink } from "./components/ContextLink";

const stateLabels = { LOW: "低", MEDIUM: "中等", HIGH: "高" } as const;
const overviewCategoryKeys = ["pressure_washers", "sump_pumps", "pressure_washer_accessories", "garden_hoses"] as const;
const overviewCategoryLabels = { pressure_washers: "高压清洗机", sump_pumps: "污水泵", pressure_washer_accessories: "高压清洗机配件", garden_hoses: "花园软管" } as const;


// Renders the overview entirely in the browser from the static JSON payloads so
// the Worker never has to run React for this page (Workers free plan: 10ms CPU).
export default function HomeClient() {
  const searchParams = useSearchParams();
  const query = Object.fromEntries(searchParams.entries());
  const requestedDate = typeof query.date === "string" ? query.date : undefined;
  const { context } = resolvePageMarketContext("overview", query);
  const labels = marketContextLabels(context);
  const [data, setData] = useState<DashboardView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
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
  const signals = buildMarketSignals({ categoryRows: [category], productMetadata: data.productMetadata });
  const signalGroups = groupMarketSignals(signals);
  const marketState = buildMarketState(category);
  const worthStudying = buildWorthStudyingProducts(buildProductRows({ observations: category.observations, comparison: category.comparison, metadata: data.productMetadata, history: category.history })).slice(0, 2);
  const brandMovement = buildBrandMovement({
    current: category.observations,
    previous: category.previousObservations ?? [],
    metadata: data.productMetadata,
  }).filter((row) => row.verified && row.delta !== 0).slice(0, 3);
  const highSignals = signals.filter(({ level }) => level === "high").length;
  const watchSignals = signals.filter(({ level }) => level === "watch").length;
  // One card per ASIN: alerts about the same product collapse into a single card,
  // while the raw event count is reported separately.
  const rankSignalEvents = (signalGroups.alerts.length ? signalGroups.alerts : signalGroups.activity);
  const seenSignalAsins = new Set<string>();
  const mergedSignals = rankSignalEvents.filter((signal) => {
    if (!signal.asin) return true;
    if (seenSignalAsins.has(signal.asin)) return false;
    seenSignalAsins.add(signal.asin);
    return true;
  });
  const displayedSignals = mergedSignals.slice(0, 5);
  const signalEventCount = rankSignalEvents.length;
  const signalAsinCount = new Set(rankSignalEvents.map((signal) => signal.asin).filter(Boolean)).size;
  const brandStructure = buildBrandStructure(category.observations, data.productMetadata);
  const top3Share = brandStructure.top3Concentration;
  const trendDays = (category.history ?? []).slice(-8).map((day) => {
    const top10 = day.observations.filter(({ rank }) => rank <= 10);
    const averageRank = top10.length ? top10.reduce((sum, row) => sum + row.rank, 0) / top10.length : null;
    return { marketDate: day.marketDate, averageRank };
  });
  const rankValues = trendDays.flatMap(({ averageRank }) => averageRank === null ? [] : [averageRank]);
  const rankMin = rankValues.length ? Math.min(...rankValues) : 1;
  const rankMax = rankValues.length ? Math.max(...rankValues) : 10;
  const overviewRows = data.overviewCategoryRows;
  const sharedMarketDates = overviewCategoryKeys
    .map((key) => overviewRows.find((row) => row.key === key)?.validMarketDates ?? [])
    .filter((dates) => dates.length > 0)
    .reduce<string[] | null>((shared, dates) => shared === null ? dates : shared.filter((date) => dates.includes(date)), null) ?? [];
  const overviewMarketDate = (requestedDate
    ? sharedMarketDates.filter((date) => date <= requestedDate).at(-1)
    : sharedMarketDates.at(-1)) ?? rawCategory.marketDate;
  const overviewCategories = overviewCategoryKeys.map((key) => {
    const row = overviewRows.find((candidate) => candidate.key === key);
    const history = row?.history ?? [];
    const currentIndex = history.findIndex(({ marketDate }) => marketDate === overviewMarketDate);
    const current = currentIndex >= 0 ? history[currentIndex].observations : row?.marketDate === overviewMarketDate ? row.observations : [];
    const previous = currentIndex > 0 ? history[currentIndex - 1].observations : [];
    return {
      key,
      label: row?.label ?? overviewCategoryLabels[key],
      marketDate: overviewMarketDate,
      observations: current,
      comparison: currentIndex > 0 ? compareRankings(previous, current) : null,
      complete: Boolean(row && currentIndex >= 0 && row.validMarketDates.includes(overviewMarketDate) && current.length === 30),
      available: Boolean(row && currentIndex >= 0),
    };
  });
  const marketSummary = !category.comparison.ready
    ? (rawCategory.observations.length ? "当前市场日已载入，尚缺少可验证的上一市场日比较。" : "当前市场日暂无此榜单的可用数据。")
    : marketState.volatility === "HIGH"
      ? `今天${labels.segment}市场波动较高，发现 ${highSignals} 个高优先级信号、${watchSignals} 个观察项和 ${signalGroups.activity.length} 条普通动态。`
    : highSignals || watchSignals
      ? `今天${labels.segment}市场发现 ${highSignals} 个高优先级信号、${watchSignals} 个观察项，另有 ${signalGroups.activity.length} 条普通动态。`
      : signalGroups.activity.length
        ? `${labels.segment}市场整体稳定，暂无高优先级异常，检测到 ${signalGroups.activity.length} 条普通市场变化。`
      : "今天市场整体较稳定，暂未检测到高优先级变化。";

  return <WorkspaceShell className="overviewWorkspace" context={context} marketDate={rawCategory.marketDate} validMarketDates={rawCategory.validMarketDates} page="overview" eyebrow={`每日简报 · ${rawCategory.marketDate}`} title={labels.category} description={marketSummary}
    evidence={<EvidenceRail items={[{ label: "数据更新", value: data.observedAt ? new Date(data.observedAt).toLocaleString("zh-CN", { hour12: false }) : "暂无" }, { label: "完整市场日", value: category.history?.length ?? 0 }, { label: "数据状态", value: data.source === "seed_fallback" ? "部分数据" : "可用", tone: data.source === "seed_fallback" ? "warning" : "good" }]} />}
    actions={<ActionDock><ContextLink href="/market" target="_top">查看市场状态 →</ContextLink><ContextLink href="/rankings" target="_top">查看榜单 →</ContextLink><ContextLink href="/reports" target="_top">打开报告 →</ContextLink></ActionDock>}
  >
    <DashboardDataNotices source={data.source} metadataAvailable={data.metadataAvailable} />
    <DecisionHero className="dashboardCommandHero" title={marketState.volatility === "HIGH" ? "市场波动较高" : "今日市场判断"} summary={marketSummary} tone={highSignals ? "danger" : watchSignals ? "warning" : "positive"}>
      <ContextLink href="/market" target="_top">查看市场状态 →</ContextLink>
    </DecisionHero>

    <section className="sectionBlock signalSection">
      <div className="sectionHeading"><div><h2>{signalGroups.alerts.length ? "今日需要关注" : "市场动态"}</h2><p>{signalEventCount} 条事件 · {signalAsinCount} 个商品 · 展示 {displayedSignals.length} 张卡片（同一商品已合并）</p></div><ContextLink href="/market" target="_top">查看全部 →</ContextLink></div>
      {displayedSignals.length ? <div className="signalStack">
        <SignalCard signal={displayedSignals[0]} context={context} marketDate={rawCategory.marketDate} featured />
        {displayedSignals.length > 1 && <div className="secondarySignalGrid">{displayedSignals.slice(1).map((signal) => <SignalCard signal={signal} context={context} marketDate={rawCategory.marketDate} key={`${signal.kind}-${signal.asin ?? signal.brand}`} />)}</div>}
      </div> : <EmptyState description="当前市场没有检测到高优先级变化，普通变化仍可在市场页面查看。" />}
    </section>

    <TrendPanel title="趋势与状态" subtitle="Top10 稳定度 = 仍留在 Top10 的 ASIN ÷ 上一有效市场日 Top10 总数 · 集中度 = Top3 品牌席位 ÷ 当前 Top30 席位 · 在榜率 = 有效在榜日 ÷ 观察窗口" metrics={[{ label: "高优先级", value: highSignals, detail: watchSignals ? `${watchSignals} 个观察` : "暂无观察", }, { label: "新入榜", value: category.comparison.ready ? category.comparison.entries ?? "—" : "—", detail: "1D · 对比上一有效市场日" }, { label: "Top10", value: marketState.top10Stability === null ? "—" : `${marketState.top10Stability}%`, detail: "1D · 留在 Top10 的 ASIN ÷ 上一市场日 Top10" }, { label: "波动", value: marketState.volatility ? stateLabels[marketState.volatility] : "—", detail: marketState.ready ? "平均绝对排名变动" : "等待比较日" }]}>
      <div className="trendSparkline" aria-label="最近有效市场日 Top10 平均排名">
        {trendDays.length ? trendDays.map(({ marketDate, averageRank }) => {
          const height = averageRank === null || rankMax === rankMin ? 46 : 28 + ((rankMax - averageRank) / (rankMax - rankMin)) * 42;
          return <div className={marketDate === rawCategory.marketDate ? "active" : ""} key={marketDate} title={`${marketDate} · Top10 平均排名 ${averageRank === null ? "—" : averageRank.toFixed(1)}`}><i style={{ height: `${height}%` }} /><span>{marketDate.slice(5)}</span></div>;
        }) : <p className="mutedText">暂无足够的有效市场日用于趋势轨道。</p>}
      </div>
    </TrendPanel>

    <section className="overviewLowerGrid">
      {worthStudying.length > 0 ? <section className="sectionBlock dashboardEvidenceActions"><div className="sectionHeading"><div><h2>值得研究</h2><p>研究优先级不代表成交概率或销量预测。</p></div><ContextLink href="/market">查看市场 →</ContextLink></div><div className="secondarySignalGrid">{worthStudying.map((row) => <article className="summarySurface" key={row.asin}><ProductIdentity asin={row.asin} title={row.title} brand={row.brand} type={row.productType} /><RankDisplay rank={row.rank} delta={row.delta} /><p>{formatExactNumber(row.reviews)} Reviews · 有效在榜日 {row.presenceDays}/{row.presenceWindowDays}</p><p><strong>为什么入选：</strong>{row.reason}</p><p><strong>数据依据：</strong>{rawCategory.marketDate} 市场日 · 比较日 {category.comparison.baselineDate??"不足"}</p><p><strong>证据缺口：</strong>需求、竞争、差异化及销售障碍仍需人工核验。</p><ContextLink href={`/products/${row.asin}?returnTo=${encodeURIComponent("/?"+serializeMarketContext(context,{date:rawCategory.marketDate}))}`} target="_top">查看产品 →</ContextLink></article>)}</div></section> : <section className="sectionBlock dashboardEvidenceActions"><div className="sectionHeading"><h2>值得研究</h2></div><EmptyState description="当前没有满足研究条件的候选产品。" /></section>}
      <article className="summarySurface">
        <div className="sectionHeading"><div><h2>品牌变化</h2><p>Top30 席位变化 · 1D</p></div></div>
        {brandMovement.length ? <div className="movementList">{brandMovement.map((row) => <div key={row.brand}><b>{row.brand}</b><span>{row.previousSeats} → {row.currentSeats}</span><strong className={row.delta > 0 ? "positive" : "negative"}>{row.delta > 0 ? `+${row.delta}` : row.delta}</strong></div>)}</div> : <p className="mutedText">其余主要品牌席位稳定。</p>}
        <ContextLink className="surfaceLink" href="/brands" target="_top">查看品牌 →</ContextLink>
      </article>
      <article className="summarySurface">
        <div className="sectionHeading"><div><h2>市场结构</h2><p>快速判断当前市场状态</p></div></div>
        <dl className="structureList">
          <div><dt>Top10 稳定度（1D）</dt><dd>{marketState.top10Stability === null ? "—" : `${marketState.top10Stability}%`}</dd></div>
          <div><dt>榜单更替</dt><dd>{marketState.turnover ? stateLabels[marketState.turnover] : "—"}</dd></div>
          <div><dt>前三品牌席位占比</dt><dd>{top3Share === null ? "—" : `${top3Share}%`}</dd></div>
        </dl>
        <ContextLink className="surfaceLink" href="/market" target="_top">查看市场 →</ContextLink>
      </article>
    </section>
    <section className="sectionBlock overviewCategorySection">
      <div className="sectionHeading"><div><h2>相关榜单</h2><p>同一市场日下的高压清洗机、水泵、配件和花园软管</p></div></div>
      <div className="overviewCategoryGrid">
        {overviewCategories.map((row) => {
          const leader = row.observations.find(({ rank }) => rank === 1);
          const status = !row.available ? "暂无数据" : row.complete ? "完整" : "部分数据";
          // "进入榜单" must land on the rankings view for that category, not back on the overview.
          const href = `/rankings?${serializeMarketContext({ marketplace: context.marketplace, category: row.key, segment: resolveSegmentForCategory("rankings", row.key) }, { date: row.marketDate })}`;
          return <article className="summarySurface overviewCategoryCard" key={row.key}>
            <div className="overviewCategoryHeader"><h3>{row.label}</h3><span className={status === "完整" ? "categoryStatusGood" : "categoryStatusWarning"}>{status}</span></div>
            <p className="overviewCategoryDate">市场日 {row.marketDate || "—"}</p>
            <dl className="structureList">
              <div><dt>榜单记录</dt><dd>{row.observations.length || "—"}</dd></div>
              <div><dt>Top1</dt><dd className="overviewCategoryLeader">{leader?.title ?? "—"}</dd></div>
              <div><dt>1D 入榜 / 出榜</dt><dd>{row.comparison?.ready ? `${row.comparison.entries ?? "—"} / ${row.comparison.exits ?? "—"}` : "—"}</dd></div>
            </dl>
            <a className="surfaceLink" href={href} target="_top">进入榜单 →</a>
          </article>;
        })}
      </div>
    </section>

  </WorkspaceShell>;
}

