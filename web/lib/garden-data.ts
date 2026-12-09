import { productionCategoryRegistry } from './category-registry.ts';
import { validateCategory } from './analytics.ts';
import type { ObservationRow, ProductMetadataRow, CategoryDayRow } from './dashboard-store.ts';
import { getWorkerDb } from "./db-provider";
type FormTerm = {pattern:string;label:string};
const FORM_TERMS:readonly FormTerm[]=[
 {pattern:'portable',label:'便携'},
 {pattern:'cordless',label:'无线'},
 {pattern:'compact',label:'紧凑'},
 {pattern:'retractable',label:'可伸缩'},
 {pattern:'wall mounted',label:'壁挂'},
 {pattern:'wall-mounted',label:'壁挂'},
 {pattern:'solar',label:'太阳能'},
 {pattern:'smart',label:'智能'},
 {pattern:'foldable',label:'折叠'},
 {pattern:'collapsible',label:'可折叠'},
 {pattern:'modular',label:'模块化'},
 {pattern:'adjustable',label:'可调'},
 {pattern:'telescoping',label:'伸缩'},
 {pattern:'quick connect',label:'快接'},
 {pattern:'leakproof',label:'防漏'},
 {pattern:'soaker',label:'渗灌'},
 {pattern:'self watering',label:'自浇灌'},
 {pattern:'battery',label:'电池'},
];
export type GardenMarketGap = {rankTopPercent:number|null;reviewBelowPercent:number|null;crossCategoryCount:number};
export type GardenProduct = {asin:string;title:string;url:string;price:number|null;rating:number|null;reviews:number|null;rank:number;rankChange:number|null;reviewGrowth:number|null;priceChange:number|null;history:{marketDate:string;rank:number;price:number|null;reviews:number|null}[];signals:string[];discoverySignals:string[];marketGap:GardenMarketGap;confidence:number;candidate:boolean;brand:string|null;score:number|null};
export type GardenCategory = {key:string;label:string;sourceUrl:string;enabled:boolean;marketDate:string|null;completeMarketDays:number;latestComplete:boolean;products:GardenProduct[]};
export type GardenData = {latestMarketDate:string|null;updatedAt:string|null;categories:GardenCategory[];weeklyReports:{key:string;title:string;marketDate:string;categoryKey:string|null}[];error?:string};
type GardenRegistry = {categoryKey:string;labelZh:string;sourceUrl:string;enabled:boolean;groupKey?:string};
function normalizedTitle(title:string|null|undefined){return String(title??'').toLowerCase().replace(/[–—]/g,'-');}
function formTermCounts(rows:readonly ObservationRow[],terms:readonly FormTerm[]){return new Map(terms.map(term=>[term,rows.filter(row=>normalizedTitle(row.title).includes(term.pattern)).length]));}
function discoveryEvidence(row:ObservationRow,currentRows:readonly ObservationRow[],firstRows:readonly ObservationRow[],crossCategoryCount:number,windowHasBaseline:boolean){
 const ranks=currentRows.map(candidate=>candidate.rank).filter(Number.isFinite);
 const reviews=currentRows.map(candidate=>candidate.reviews).filter((value):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0);
 const rankTopPercent=ranks.length?Math.round((ranks.filter(rank=>rank<=row.rank).length/ranks.length)*100):null;
 const reviewBelowPercent=typeof row.reviews==='number'&&reviews.length?Math.round((reviews.filter(review=>review>=row.reviews!).length/reviews.length)*100):null;
 const marketGap:GardenMarketGap={rankTopPercent,reviewBelowPercent,crossCategoryCount};
 const signals:string[]=[];
 if(rankTopPercent!==null&&reviewBelowPercent!==null&&rankTopPercent<=35&&reviewBelowPercent>=65)signals.push(`相对低评论壁垒：排名前 ${rankTopPercent}% · 评论低于同榜 ${reviewBelowPercent}% 商品`);
 if(windowHasBaseline){
  const currentCounts=formTermCounts(currentRows,FORM_TERMS);const firstCounts=formTermCounts(firstRows,FORM_TERMS);
  for(const term of FORM_TERMS){
   const current=currentCounts.get(term)??0;const first=firstCounts.get(term)??0;
   if(current>0&&(first===0||current>=Math.max(2,first*2)))signals.push(current>=2?`新形态词多 ASIN 出现：${term.label}（${current} 个）`:`新形态词首次进入：${term.label}`);
  }
 }
 if(crossCategoryCount>1)signals.push(`跨 Garden 榜单出现：${crossCategoryCount} 个榜单`);
 return {signals,marketGap};
}
export function meetsGardenCandidateThresholds(completeDays:number, confidence:number, score:number|null, signalCount:number) {
 return completeDays>=7&&confidence>=50&&score!==null&&score>=45&&signalCount>0;
}
export function buildGardenData(input:{categories:readonly GardenRegistry[];categoryDays:readonly Pick<CategoryDayRow,'market_date'|'category_key'|'complete'>[];observations:readonly ObservationRow[];metadata:readonly ProductMetadataRow[];latestMarketDate?:string|null}):GardenData {
 const latestMarketDate=input.latestMarketDate??input.categoryDays.map(d=>d.market_date).sort().at(-1)??null;
 const categories=input.categories.map((category):GardenCategory=>{
  const rows=input.observations.filter(r=>r.category_key===category.categoryKey);
  const dates=[...new Set(input.categoryDays.filter(d=>d.category_key===category.categoryKey&&d.complete===1).map(d=>d.market_date))].sort().filter(date=>validateCategory(rows.filter(r=>r.market_date===date)).complete);
  const marketDate=dates.at(-1)??null; const windowDates=dates.slice(-7);
  const currentRows=rows.filter(r=>r.market_date===marketDate);const firstRows=rows.filter(r=>r.market_date===windowDates[0]);
  const crossCategoryCounts=new Map<string,Set<string>>();for(const observation of input.observations.filter(r=>r.market_date===marketDate)){const memberships=crossCategoryCounts.get(observation.asin)??new Set<string>();memberships.add(observation.category_key);crossCategoryCounts.set(observation.asin,memberships);}
  const products=currentRows.map((row):GardenProduct=>{
   const history=rows.filter(r=>r.asin===row.asin&&windowDates.includes(r.market_date)).sort((a,b)=>a.market_date.localeCompare(b.market_date)).map(r=>({marketDate:r.market_date,rank:r.rank,price:r.price,reviews:r.reviews}));
   const first=history[0];const comparable=history.length>=2;
   const rankChange=comparable?first.rank-row.rank:null;
   const reviewGrowth=comparable&&first.reviews!==null&&row.reviews!==null&&row.reviews>=first.reviews?row.reviews-first.reviews:null;
   const priceChange=comparable&&first.price!==null&&row.price!==null?row.price-first.price:null;
   const signals:string[]=[];
   if(rankChange!==null&&rankChange>=20)signals.push('排名快速提升');
   if(history.some((h,i)=>i>0&&Math.abs(h.rank-history[i-1].rank)>=20))signals.push('短期大幅波动，需核查促销');
   if(comparable&&first.reviews!==null&&row.reviews!==null&&row.reviews<first.reviews)signals.push('评论数回落，需核查数据异常');
   if(row.rank<=20&&row.reviews!==null&&row.reviews<=500)signals.push('高排名低评论');
   const newEntry=windowDates.length>=2&&!rows.some(r=>r.asin===row.asin&&r.market_date===windowDates[0]);
   if(newEntry)signals.push('窗口内新入榜');
   const reviewsPerDay=reviewGrowth===null?null:reviewGrowth/Math.max(1,history.length-1);
   if(reviewsPerDay!==null&&reviewsPerDay>=10)signals.push('评论增长较快');
   let available=0,total=0;
   if(rankChange!==null){available+=30;total+=Math.max(0,Math.min(100,rankChange/20*100))*30;}
   if(reviewsPerDay!==null){available+=20;total+=Math.min(100,reviewsPerDay/10*100)*20;}
   if(row.rating!==null){available+=15;total+=Math.max(0,Math.min(100,(row.rating-3.5)/1.5*100))*15;}
   if(windowDates.length>=2){available+=15;total+=(newEntry?100:0)*15;}
   // Brand growth unavailable: do not invent it from title or present brand concentration.
   const confidence=Math.round(available*Math.min(1,history.length/7));
   const score=available?Math.round(total/available):null;
   const metadata=input.metadata.find(m=>m.asin===row.asin);
   const discovery=discoveryEvidence(row,currentRows,firstRows,crossCategoryCounts.get(row.asin)?.size??1,windowDates.length>=2);
   return {...row,rankChange,reviewGrowth,priceChange,history,signals,discoverySignals:discovery.signals,marketGap:discovery.marketGap,confidence,score,candidate:meetsGardenCandidateThresholds(windowDates.length,confidence,score,signals.length),brand:metadata?.brandSource==='verified_metadata'?metadata.normalizedBrand:null};
  });
  return {key:category.categoryKey,label:category.labelZh,sourceUrl:category.sourceUrl,enabled:category.enabled,marketDate,completeMarketDays:dates.length,latestComplete:marketDate!==null&&marketDate===latestMarketDate,products};
 });
 return {latestMarketDate,updatedAt:null,categories,weeklyReports:[]};
}
export function gardenRegistryCategories():readonly GardenRegistry[] {
 return productionCategoryRegistry.categories.filter(c=>(c as GardenRegistry).groupKey==='patio_lawn_garden'||c.categoryKey==='patio_lawn_garden'||c.categoryKey.startsWith('garden_'));
}
export async function loadGardenData():Promise<GardenData> {
 const categories=gardenRegistryCategories();
 try {
  const {getD1,ensureSchema}=getWorkerDb(); const db=getD1();await ensureSchema(db);
  // Scope queries to garden and bound history; old project records are untouched.
  const keys=categories.map(c=>c.categoryKey); if(!keys.length)return {latestMarketDate:null,updatedAt:null,categories:[],weeklyReports:[]};
  const placeholders=keys.map(()=>'?').join(',');
  const latest=await db.prepare('SELECT MAX(market_date) AS date FROM category_days').first<{date:string|null}>();
  const latestSnapshot=await db.prepare('SELECT observed_at FROM snapshots WHERE market_date = ? ORDER BY observed_at DESC LIMIT 1').bind(latest?.date??'1970-01-01').first<{observed_at:string|null}>();
  const [days,observations,metadata,reports]=await Promise.all([
   db.prepare(`SELECT market_date,category_key,complete FROM category_days WHERE category_key IN (${placeholders}) AND market_date>=date(?,'-90 days')`).bind(...keys,latest?.date??'1970-01-01').all<CategoryDayRow>(),
   db.prepare(`SELECT market_date,category_key,rank,asin,title,url,price,rating,reviews FROM observations WHERE category_key IN (${placeholders}) AND market_date>=date(?,'-90 days') ORDER BY market_date,category_key,rank`).bind(...keys,latest?.date??'1970-01-01').all<ObservationRow>(),
   db.prepare(`SELECT DISTINCT m.asin,m.normalized_brand,m.brand_source FROM product_metadata m JOIN observations o ON o.asin=m.asin WHERE m.marketplace='AMAZON_US' AND o.category_key IN (${placeholders})`).bind(...keys).all<{asin:string;normalized_brand:string|null;brand_source:string}>(),
   db.prepare(`SELECT key,title,market_date,category_key FROM reports WHERE kind='weekly' AND category_key IN (${placeholders}) ORDER BY market_date DESC LIMIT 30`).bind(...keys).all<{key:string;title:string;market_date:string;category_key:string|null}>(),
  ]);
  const data=buildGardenData({categories,categoryDays:days.results,observations:observations.results,metadata:metadata.results.map(m=>({asin:m.asin,normalizedBrand:m.normalized_brand,brandSource:m.brand_source} as ProductMetadataRow)),latestMarketDate:latest?.date});
  return {...data,updatedAt:latestSnapshot?.observed_at??null,weeklyReports:reports.results.map(r=>({key:r.key,title:r.title,marketDate:r.market_date,categoryKey:r.category_key}))};
 }catch(error){console.error('garden_data_unavailable',error);return {...buildGardenData({categories,categoryDays:[],observations:[],metadata:[]}),error:'数据暂时无法读取，请稍后重试。'};}
}
