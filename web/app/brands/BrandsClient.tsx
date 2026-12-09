"use client";

/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- the brand history table is a keyboard-scrollable region */
import type { Metadata } from "next";
import { loadLiveDashboard, type DashboardView } from "@/lib/live-dashboard-data";
import { createClientDashboardStore, loadClientDashboardData } from "@/lib/client-store";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { buildAnalyticalCategory, buildBrandMovement, buildBrandSeatTrend, buildBrandStructure } from "@/lib/ui-intelligence";
import { WorkspaceShell } from "../components/WorkspaceShell";
import { EvidenceRail } from "../components/EvidenceRail";
import { DashboardDataNotices } from "../components/DashboardDataNotices";
import { marketContextLabels, resolvePageMarketContext, serializeMarketContext } from "@/lib/market-context";
import { EmptyState } from "../components/EmptyState";


export default function BrandsClient() {
  const searchParams = useSearchParams();
  const query = Object.fromEntries(searchParams.entries());
  const { context } = resolvePageMarketContext("brands", query);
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
  const sevenDayMovements = buildBrandSeatTrend(category.history ?? [], data.productMetadata, 7);
  const oneDayMovements = category.comparison.ready
    ? buildBrandMovement({ current: category.observations, previous: category.previousObservations ?? [], metadata: data.productMetadata }).filter(({ verified }) => verified)
    : [];
  const trendReady = (category.history?.length ?? 0) >= 8;
  const structure = buildBrandStructure(category.observations, data.productMetadata, 500);
  const sevenDayByBrand = new Map(sevenDayMovements.map((row) => [row.brand, row]));
  const oneDayByBrand = new Map(oneDayMovements.map((row) => [row.brand, row]));
  const structureBrandNames = new Set(structure.rows.map(({ brand }) => brand));
  const movementFor = (brand: string, movements: typeof sevenDayMovements, movementByBrand: Map<string, typeof sevenDayMovements[number]>) => brand === "Unknown"
    ? null
    : brand === "其他"
      ? movements.filter(({ brand: candidate }) => !structureBrandNames.has(candidate)).reduce((sum, item) => sum + item.delta, 0)
      : movementByBrand.get(brand)?.delta ?? 0;
  const presence = structure.rows.map((row) => ({
    brand: row.brand,
    currentSeats: row.seats,
    seatShare: row.seatShare,
    oneDayDelta: category.comparison.ready ? movementFor(row.brand, oneDayMovements, oneDayByBrand) : null,
    sevenDayDelta: trendReady ? movementFor(row.brand, sevenDayMovements, sevenDayByBrand) : null,
  }));
  const primaryBrandNames = new Set(structure.rows.filter(({ brand }) => brand !== "其他" && brand !== "Unknown").map(({ brand }) => brand));
  const metadataByAsin = new Map(data.productMetadata.map((row) => [row.asin, row]));
  const maxSeats = Math.max(1, ...presence.map((row) => row.currentSeats));
  const brandHistory = (category.history ?? []).toSorted((a, b) => a.marketDate.localeCompare(b.marketDate)).map((day) => {
    const byBrand = new Map<string, { seats: number; top10: number; rankTotal: number }>();
    day.observations.forEach((observation) => { const brand = metadataByAsin.get(observation.asin)?.normalizedBrand ?? "Unknown"; const item = byBrand.get(brand) ?? { seats: 0, top10: 0, rankTotal: 0 }; item.seats += 1; item.top10 += observation.rank <= 10 ? 1 : 0; item.rankTotal += observation.rank; byBrand.set(brand, item); });
    return { marketDate: day.marketDate, values: [...byBrand].map(([brand, item]) => ({ brand, seats: item.seats, top10: item.top10, averageRank: (item.rankTotal / item.seats).toFixed(1) })) };
  });
  const historyWindow = query.history === "all" ? "all" : "30";
  const visibleHistory = historyWindow === "all" ? brandHistory : brandHistory.slice(-30);
  const historyRowCount = visibleHistory.reduce((sum, day) => sum + day.values.filter((row) => row.brand !== "Unknown").slice(0, 10).length, 0);
  const historyHref = (mode: "30" | "all") => `/brands?${serializeMarketContext(context, mode === "all" ? { date: rawCategory.marketDate, history: "all" } : { date: rawCategory.marketDate })}`;

  return <WorkspaceShell className="brandsWorkspace" context={context} marketDate={rawCategory.marketDate} validMarketDates={rawCategory.validMarketDates} page="brands" eyebrow="品牌结构" title="品牌" description={`观察 ${labels.category} · ${labels.segment} 在 Top30 中的品牌席位、头部存在与变化。`}
    evidence={<EvidenceRail items={[{ label: "Top30 品牌数", value: structure.brandCount }, { label: "Top3 集中度", value: structure.top3Concentration === null ? "—" : `${structure.top3Concentration}%` }, { label: "7D 趋势", value: trendReady ? "可用" : "积累中", tone: trendReady ? "good" : "warning" }]} />}
  >
    <DashboardDataNotices source={data.source} metadataAvailable={data.metadataAvailable} />
    <section className="brandPresenceSurface">
      <div className="sectionHeading"><div><h2>品牌分布</h2><p>当前席位、席位占比与 7D 有效市场日趋势</p></div></div>
      {!trendReady && <p className="sourceNotice" role="status">当前已有 {category.history?.length ?? 0} 个完整市场日；有效市场日不足，暂无法计算 7D 席位趋势。</p>}
      {presence.length ? <div className="brandBars">{presence.map((row) => <div key={row.brand}><b>{row.brand === "Unknown" ? "未知品牌" : row.brand}</b><div><i style={{ width: `${row.currentSeats / maxSeats * 100}%` }} /></div><strong>{row.currentSeats} · {row.seatShare}%</strong></div>)}</div> : <p className="mutedText">当前没有可验证品牌证据。</p>}
      <p className="metricDefinition">席位占比 = 该品牌在榜数 ÷ 当前市场全部有效席位（{structure.denominator}）。其他与未知品牌分列；未知品牌不输出扩张或收缩结论，不代表销量或市场份额。Top3 集中度：{structure.top3Concentration === null ? "—" : `${structure.top3Concentration}%`}。</p>
    </section>
    <section className="sectionBlock">
      <div className="sectionHeading"><div><h2>品牌历史趋势</h2><p>按真实有效市场日统计 Top30 席位、Top10 席位和平均排名。Unknown 单独保留。</p></div><div className="historyWindow" role="group" aria-label="品牌历史区间">{historyWindow === "30" ? <><a className="active" aria-current="true" href={historyHref("30")}>最近 30 个市场日</a><a href={historyHref("all")}>全部历史</a></> : <><a href={historyHref("30")}>最近 30 个市场日</a><a className="active" aria-current="true" href={historyHref("all")}>全部历史</a></>}<span>共 {historyRowCount} 行</span></div></div>
      {brandHistory.length >= 2 ? <div className="historyTableScroll" tabIndex={0} role="region" aria-label="品牌历史趋势表格，可滚动查看"><table><thead><tr><th>市场日</th><th>品牌</th><th>Top30 席位</th><th>Top10 席位</th><th>平均排名</th></tr></thead><tbody>{visibleHistory.flatMap(day => day.values.filter(row => row.brand !== "Unknown").slice(0, 10).map(row => <tr key={`${day.marketDate}-${row.brand}`}><td>{day.marketDate}</td><td>{row.brand}</td><td>{row.seats}</td><td>{row.top10}</td><td>{row.averageRank}</td></tr>))}</tbody></table></div> : <p className="sourceNotice" role="status">有效市场日不足，暂无法计算品牌历史趋势。</p>}
      {brandHistory.length >= 2 && <p className="tableScrollHint">表格区域可上下滚动查看全部 {historyRowCount} 行。</p>}
    </section>
    <section className="rankingSurface tableScroll"><table className="brandTable"><thead><tr><th>品牌</th><th>榜单席位</th><th>席位占比</th><th>Top10</th><th>1D</th><th>7D</th><th>平均排名</th></tr></thead><tbody>{presence.map((row) => {
      const brandRows = category.observations.filter((observation) => {
        const brand = metadataByAsin.get(observation.asin)?.normalizedBrand;
        return row.brand === "Unknown" ? !brand : row.brand === "其他" ? Boolean(brand && !primaryBrandNames.has(brand)) : brand === row.brand;
      });
      const top10 = brandRows.filter((observation) => observation.rank <= 10).length;
      const average = brandRows.length ? (brandRows.reduce((sum, observation) => sum + observation.rank, 0) / brandRows.length).toFixed(1) : "—";
      const deltaCell = (delta: number | null) => <td className={`numberCell ${delta !== null && delta > 0 ? "positive" : delta !== null && delta < 0 ? "negative" : "neutral"}`}>{delta === null ? "—" : delta > 0 ? `+${delta}` : delta}</td>;
      return <tr key={row.brand}><td><b>{row.brand === "Unknown" ? "未知品牌" : row.brand}</b></td><td className="numberCell">{row.currentSeats}</td><td className="numberCell">{row.seatShare}%</td><td className="numberCell">{top10}</td>{deltaCell(row.oneDayDelta)}{deltaCell(row.sevenDayDelta)}<td className="numberCell">{average}</td></tr>;
    })}</tbody></table></section>
  </WorkspaceShell>;
}
