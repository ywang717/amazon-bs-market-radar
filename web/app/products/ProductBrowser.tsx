"use client";

import { useMemo } from "react";
import { formatCompactNumber, formatDeal, formatPrice, HIGH_PRESENCE_THRESHOLD, type ProductIntelligenceRow } from "@/lib/ui-intelligence";
import { ProductIdentity } from "../components/ProductIdentity";
import { RankDelta, RankDisplay } from "../components/RankDisplay";
import { productTypeFiltersForContext, serializeMarketContext, type MarketContext, type SegmentKey } from "@/lib/market-context";

import { useViewQuery } from "../components/useViewQuery";
import { readChoice } from "@/lib/view-state";
import { CsvDownloadButton } from "../components/CsvDownloadButton";
import { WatchlistButton } from "../components/WatchlistButton";
import { ProductComparePanel } from "./ProductComparePanel";

const filters = ["全部", "上升", "下降", "Top10", "新入榜", "高在榜率"] as const;
type Filter = (typeof filters)[number];

export function ProductBrowser({ rows, context, marketDate, emptyReason }: { rows: ProductIntelligenceRow[]; context: MarketContext; marketDate: string; emptyReason?: string }) {
  const { params, update } = useViewQuery();
  const query = params.get("q") ?? "";
  const filter = readChoice<Filter>(params, "filter", filters, "全部");
  const typeFilter = readChoice<SegmentKey | "all">(params, "productType", ["all", ...productTypeFiltersForContext(context).map(t => t.key)], "all");
  const sort = params.get("sort") ?? "rank"; const direction = params.get("direction") === "desc" ? -1 : 1;
  const compareAsins = (params.get("compare_asins") ?? "").split(",").filter(Boolean).slice(0, 4);
  const returnQuery = new URLSearchParams(params); returnQuery.delete("returnTo");
  const returnTo = `/products?${returnQuery}`;
  const typeFilters = useMemo(() => productTypeFiltersForContext(context), [context]);
  const visible = useMemo(() => rows.filter((row) => {
    const matchesQuery = `${row.title} ${row.asin} ${row.brand ?? ""}`.toLowerCase().includes(query.trim().toLowerCase());
    const matchesFilter = filter === "全部"
      || (filter === "上升" && (row.delta ?? 0) > 0)
      || (filter === "Top10" && row.rank <= 10)
      || (filter === "新入榜" && row.isNew)
      || (filter === "下降" && (row.delta ?? 0) < 0)
      || (filter === "高在榜率" && (row.presencePercent ?? 0) >= HIGH_PRESENCE_THRESHOLD);
    const allowedTypes = typeFilter === "all" ? null : typeFilters.find(({ key }) => key === typeFilter)?.productTypes;
    return matchesQuery && matchesFilter && (!allowedTypes || allowedTypes.includes(row.productType));
  }).toSorted((a,b) => { const av = sort === "delta" ? a.delta : sort === "price" ? a.price : sort === "reviews" ? a.reviews : sort === "presence" ? a.presencePercent : a.rank; const bv = sort === "delta" ? b.delta : sort === "price" ? b.price : sort === "reviews" ? b.reviews : sort === "presence" ? b.presencePercent : b.rank; if (av == null && bv == null) return 0; if (av == null) return 1; if (bv == null) return -1; return (Number(av)-Number(bv))*direction; }), [rows, query, filter, typeFilter, typeFilters, sort, direction]);

  const selectedRows = visible.filter(row => compareAsins.includes(row.asin));
  return <>
    <ProductComparePanel rows={selectedRows} onClear={() => update({ compare_asins: null })} />
    <div className="productBrowserControls">
      <label className="productSearch"><span className="srOnly">搜索产品</span><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => update({ q: event.target.value }, true)} placeholder="搜索 ASIN / 产品 / 品牌" /></label>
      <div className="filterChips" role="group" aria-label="产品筛选">{filters.map((item) => <button type="button" aria-pressed={filter === item} onClick={() => update({ filter: item === "全部" ? null : item })} key={item}>{item}</button>)}</div>
      {typeFilters.length ? <div className="filterChips" role="group" aria-label="产品类型筛选"><button type="button" aria-pressed={typeFilter === "all"} onClick={() => update({ productType: null })}>全部类型</button>{typeFilters.map((item) => <button type="button" aria-pressed={typeFilter === item.key} onClick={() => update({ productType: item.key })} key={item.key}>{item.label}</button>)}</div> : null}
      <button type="button" onClick={() => update({ q: null, filter: null, productType: null })}>清除产品筛选</button>
      <label>排序<select aria-label="排序字段" value={sort} onChange={(event) => update({ sort: event.target.value })}><option value="rank">排名</option><option value="delta">排名变化</option><option value="price">价格</option><option value="reviews">评论数</option><option value="presence">在榜率</option></select></label><button type="button" title="点击切换排序方向" aria-label={`当前${direction === 1 ? "升序" : "降序"}，点击切换`} onClick={() => update({ direction: direction === 1 ? "desc" : null })}>排序：{direction === 1 ? "升序 ↑" : "降序 ↓"}</button><CsvDownloadButton filename={`products-${marketDate}.csv`} rows={visible.map(({ asin,title,rank,delta,price,reviews,presencePercent }) => ({ asin,title,rank,delta,price,reviews,presencePercent }))} />
    </div>
    {visible.length ? <div className="rankingSurface tableScroll"><table className="productBrowserTable"><thead><tr><th>产品</th><th>品牌</th><th>当前排名</th><th>1D</th><th title="有效市场日不足，暂无法计算 7D 趋势。">7D</th><th>价格</th><th>优惠</th><th>评论数</th><th>在榜率</th></tr></thead><tbody>{visible.map((row) => <tr key={row.asin}>
      <td><ProductIdentity asin={row.asin} title={row.title} type={row.productType} href={`/products/${row.asin}?${serializeMarketContext(context, { date: marketDate })}&returnTo=${encodeURIComponent(returnTo)}`} /><WatchlistButton asin={row.asin} /><label><input type="checkbox" checked={compareAsins.includes(row.asin)} disabled={!compareAsins.includes(row.asin)&&compareAsins.length>=4} onChange={() => update({ compare_asins: compareAsins.includes(row.asin) ? compareAsins.filter(x=>x!==row.asin).join(",") || null : [...compareAsins,row.asin].join(",") })}/>对比</label></td>
      <td>{row.brand ?? "未知品牌"}</td>
      <td><RankDisplay rank={row.rank} /></td>
      <td>{row.isNew ? <span className="entryLabel">新入榜</span> : <RankDelta delta={row.delta} />}</td>
      <td title={row.sevenDayDelta === null ? "有效市场日不足，暂无法计算 7D 趋势。" : undefined}><RankDelta delta={row.sevenDayDelta} comparisonLabel="较 7 个有效市场日前" /></td>
      <td className="numberCell">{row.priceQuality === "suspicious" ? <span className="priceWarning" title={`价格可能异常：当前 ${formatPrice(row.price)}，历史参考中位数 ${formatPrice(row.priceReferenceMedian)}。请核查原始数据。`}>{formatPrice(row.price)} ⚠</span> : formatPrice(row.price)}</td>
      <td className="numberCell">{formatDeal(row)}</td>
      <td className="numberCell">{formatCompactNumber(row.reviews)}</td>
      <td><span className="presenceBadge">{row.presencePercent === null ? "—" : `${row.presenceDays}/${row.presenceWindowDays} · ${row.presencePercent}%`}</span></td>
    </tr>)}</tbody></table></div> : <div className="emptyState"><span aria-hidden="true">✓</span><div><h3>{emptyReason ? "当前市场暂无完整数据" : "没有匹配产品"}</h3><p>{emptyReason ?? "调整关键词或筛选条件后重试。"}</p></div></div>}
  </>;
}
