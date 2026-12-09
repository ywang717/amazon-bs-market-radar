"use client";

import Link from "next/link";
import { loadLiveDashboard, loadLiveProduct, type DashboardView } from "@/lib/live-dashboard-data";
import { createClientDashboardStore, loadClientDashboardData } from "@/lib/client-store";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { readExplicitSpecificationsForProduct } from "@/lib/product-specs";
import type { ProductMetadata } from "@/lib/product-metadata";
import { safeListReturn } from "@/lib/view-state";
import { isValidAsin } from "@/lib/public-validation";
import { buildAnalyticalCategory, buildProductRankTimeline, formatCompactNumber, formatDeal, formatExactNumber, formatPrice, formatRating, resolveProductTimelineStatus } from "@/lib/ui-intelligence";
import { filterAnalyticalMarket, resolvePageMarketContext, serializeMarketContext } from "@/lib/market-context";
import { MarketContext } from "../../components/MarketContext";
import { ProductIdentity } from "../../components/ProductIdentity";
import { QualityBadge } from "../../components/QualityBadge";
import { RankDisplay } from "../../components/RankDisplay";
import { TimelineEvent } from "../../components/TimelineEvent";
import { RankHistoryChart } from "../RankHistoryChart";



function productEvidenceRange(history: Array<{ marketDate: string }>) {
  const start = history[0]?.marketDate ?? "";
  const end = history.at(-1)?.marketDate ?? start;
  return start && end && start !== end ? `${start} 至 ${end}` : `市场日 ${end || start}`;
}


export default function ProductDetailClient() {
  const params = useParams<{ asin: string }>();
  const asin = String(params?.asin ?? "");
  const searchParams = useSearchParams();
  const query = Object.fromEntries(searchParams.entries());
  const { context } = resolvePageMarketContext("product_detail", query);
  const requestedDate = typeof query.date === "string" ? query.date : undefined;
  const [loaded, setLoaded] = useState<{ result: Awaited<ReturnType<typeof loadLiveProduct>>; dashboard: DashboardView } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!isValidAsin(asin)) {
      Promise.resolve().then(() => { if (!cancelled) setFailed(true); });
      return () => { cancelled = true; };
    }
    loadClientDashboardData()
      .then((payload) => {
        const store = createClientDashboardStore(payload);
        return Promise.all([loadLiveProduct(asin, { store, context, marketDate: requestedDate }), loadLiveDashboard({ store, marketDate: requestedDate })]);
      })
      .then(([result, dashboard]) => { if (!cancelled) setLoaded({ result, dashboard }); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [asin, requestedDate, context]);
  if (failed) return <section className="sectionBlock"><p role="alert">未找到该产品，或数据加载失败。</p></section>;
  if (!loaded) return <section className="sectionBlock"><p className="sourceNotice" role="status">正在加载产品数据…</p></section>;
  const { result, dashboard } = loaded;
  if (result.status === "not_found") return <section className="sectionBlock"><p role="alert">未找到该产品。</p></section>;

  const { current, category, history, bestRank, daysListed, evidence } = result.product;
  const productMetadata = (dashboard.productMetadata as ProductMetadata[]).find((row) => row.asin === current.asin) ?? null;
  const hasMetadata = productMetadata !== null;
  if (category.key !== context.category || (hasMetadata && filterAnalyticalMarket([current], dashboard.productMetadata as ProductMetadata[], context).length === 0)) return <section className="sectionBlock"><p role="alert">该产品不属于当前市场分群。</p></section>;
  const rawCategory = dashboard.overviewCategoryRows.find((row) => row.key === context.category)!;
  const analyticalCategory = buildAnalyticalCategory(rawCategory, dashboard.productMetadata, context);
  const analyticalHistory = analyticalCategory.history ?? [];
  const reliableHistory = hasMetadata && dashboard.metadataAvailable
    ? analyticalHistory
    : rawCategory.history ?? [];
  const timelineHistory = reliableHistory.length
    ? reliableHistory
    : [{ marketDate: rawCategory.marketDate, observations: [current] }];
  const timeline = buildProductRankTimeline(timelineHistory, current.asin);
  const timelineStatus = resolveProductTimelineStatus(timeline);
  const currentObservation = timelineStatus.currentObservation;
  const lastListedObservation = timelineStatus.lastListedObservation ?? current;
  const marketDate = rawCategory.marketDate;
  const explicitSpecs = readExplicitSpecificationsForProduct(category.key, productMetadata?.productType ?? "unknown", current.title);
  const delta = timelineStatus.delta;

  return <>
    <MarketContext marketDate={marketDate} validMarketDates={dashboard.overviewCategoryRows.find((row) => row.key === context.category)?.validMarketDates} context={context} page="product_detail" />
    {result.source === "seed_fallback" && <p className="sourceNotice" role="status">实时数据暂不可用，当前展示已验证回退数据。</p>}
    <header className="productDetailHeader">
      <ProductIdentity asin={current.asin} title={current.title} type={productMetadata?.productType ?? "unknown"} brand={productMetadata?.normalizedBrand ?? productMetadata?.rawBrand ?? null} />
      {currentObservation
        ? <div className="productCurrentStatus"><RankDisplay rank={currentObservation.rank} delta={delta} /><strong>{formatPrice(currentObservation.price)}</strong><span>{formatRating(currentObservation.rating)}</span><span>{formatCompactNumber(currentObservation.reviews)} 条评论</span></div>
        : <div className="productCurrentStatus"><strong>已退出 Top30</strong><span>当前排名 —</span><span>最后在榜 {timelineStatus.lastListedMarketDate ?? "—"}</span></div>}
      <a className="amazonLink" href={current.url} target="_blank" rel="noreferrer">查看 Amazon ↗</a>
    </header>

    <section className="dashboardGrid productTimelineGrid">
      <article className="panel wide trendPanel">
        <div className="panelHead"><div><h2>排名时间线</h2><p>纵轴已反转：顶部为 #1，底部为 #30</p></div><QualityBadge tone={daysListed >= 5 ? "good" : "warning"}>{daysListed} 个市场日</QualityBadge></div>
        <RankHistoryChart points={timeline.points.map(({ marketDate, observation, delta, xPercent, yPercent }) => ({ marketDate, rank: observation?.rank ?? null, delta, xPercent, yPercent, price: observation?.price ?? null, reviews: observation?.reviews ?? null }))} axisLabels={timeline.axisLabels} />
      </article>
      <article className="panel productSnapshot"><h2>{currentObservation ? "当前状态" : `最后在榜观测（${timelineStatus.lastListedMarketDate ?? "—"}）`}</h2><dl><div><dt>历史最佳</dt><dd>#{bestRank}</dd></div><div><dt>有效在榜日</dt><dd>{daysListed}</dd></div><div><dt>证据充分度</dt><dd>{evidence}</dd></div><div><dt>优惠</dt><dd>{formatDeal(currentObservation ?? lastListedObservation)}</dd></div></dl></article>
    </section>

    <section className="productDetailLower">
      <article className="panel"><div className="panelHead"><div><h2>时间线事件</h2><p>只记录可验证的排名、价格和优惠变化</p></div></div><ul className="timelineEventList">{[...timeline.events].reverse().slice(0, 8).map((event, index) => <TimelineEvent kind={event.kind} date={event.marketDate} detail={event.detail} key={`${event.marketDate}-${event.kind}-${index}`} />)}</ul></article>
      <article className="panel detailList"><h2>在榜与评论</h2><dl><div><dt>市场日</dt><dd>{marketDate}</dd></div><div><dt>当前层级</dt><dd>{currentObservation ? currentObservation.rank <= 10 ? "Top10" : "Top30" : "已退出 Top30"}</dd></div><div><dt>星级</dt><dd>{currentObservation ? formatRating(currentObservation.rating) : "—"}</dd></div><div><dt>评论数</dt><dd>{currentObservation ? formatExactNumber(currentObservation.reviews) : "—"}</dd></div>{!currentObservation && <div><dt>最后在榜观测</dt><dd>{timelineStatus.lastListedMarketDate ?? "—"}</dd></div>}</dl><p>缺失字段不插值、不猜测。</p></article>
    </section>

    {explicitSpecs.length > 0 && <section className="panel detailList sellerObservationPanel">
      <div className="panelHead"><div><h2>产品事实</h2><p>只保留公开可验证事实；缺失字段不以数值代替。</p></div><QualityBadge tone="good">参数已明确</QualityBadge></div>
      <dl className="sellerEvidenceList"><div><dt>数据范围</dt><dd>{productEvidenceRange(history)}</dd></div><div><dt>样本量</dt><dd>{history.length} 条可验证历史观测</dd></div><div><dt>完整度</dt><dd>未单独判定（单商品页仅统计该 ASIN 的可验证历史观测）</dd></div><div><dt>证据充分度</dt><dd>{evidence}</dd></div><div><dt>非因果提示</dt><dd>仅描述可验证公开事实，不代表因果关系。</dd></div></dl>
      <dl className="sellerSpecList">{explicitSpecs.map((spec) => <div key={`${spec.label}-${spec.value}`}><dt>{spec.label}</dt><dd>{spec.value}</dd></div>)}</dl>
    </section>}
    <Link target="_top" prefetch={false} href={safeListReturn(query.returnTo, `/products?${serializeMarketContext(context, { date: marketDate })}`)} className="backLink">{safeListReturn(query.returnTo, "/products").startsWith("/rankings") ? "← 返回榜单" : ["/market", "/reports", "/?"].some(path => safeListReturn(query.returnTo, "/products").startsWith(path)) ? "← 返回研究入口" : "← 返回产品列表"}</Link>
  </>;
}
