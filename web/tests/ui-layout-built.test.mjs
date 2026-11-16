import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = async (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("overview uses command hero, trend rail, and evidence action zones", async () => {
  const value = await source("app/page.tsx");
  assert.match(value, /dashboardCommandHero/);
  assert.match(value, /TrendPanel/);
  assert.match(value, /dashboardEvidenceActions/);
});

test("reports and analysis expose split workspace layout hooks", async () => {
  const [reports, archive, analysis] = await Promise.all([
    source("app/reports/page.tsx"),
    source("app/reports/ReportsArchive.tsx"),
    source("app/analysis/AnalysisCenter.tsx"),
  ]);
  assert.match(reports, /reportWorkspaceGrid/);
  assert.match(reports, /reportEvidenceActions/);
  assert.match(archive, /reportArchivePanel/);
  assert.match(analysis, /analysisWorkspaceGrid/);
  assert.match(analysis, /analysisTimelineRail/);
});

test("garden pages expose the shared command and timeline layout", async () => {
  const [overview, products, opportunities, browser, css] = await Promise.all([
    source("app/garden/page.tsx"),
    source("app/garden/products/page.tsx"),
    source("app/garden/opportunities/page.tsx"),
    source("app/garden/product-browser.tsx"),
    source("app/garden/garden.css"),
  ]);
  assert.match(overview, /gardenCommandFrame/);
  assert.match(overview, /EvidenceRail/);
  assert.match(overview, /gardenStats/);
  assert.match(products, /gardenCommandGrid/);
  assert.match(opportunities, /gardenCommandGrid/);
  assert.match(opportunities, /gardenEvidenceRail/);
  assert.match(opportunities, /gardenTimelinePanel/);
  assert.match(browser, /gardenTimelinePanel/);
  assert.match(css, /\.gardenCommandGrid/);
});

test("overview exposes the four monitored category summaries", async () => {
  const page = await source("app/page.tsx");
  assert.match(page, /overviewCategoryGrid/);
  assert.match(page, /pressure_washers/);
  assert.match(page, /sump_pumps/);
  assert.match(page, /pressure_washer_accessories/);
  assert.match(page, /garden_hoses/);
  assert.match(page, /serializeMarketContext/);
});

test("overview category grid has responsive wide, medium, and narrow layouts", async () => {
  const css = await source("app/v2.css");
  assert.match(css, /\.overviewCategoryGrid\s*\{[^}]*grid-template-columns:\s*repeat\(4,/s);
  assert.match(css, /@media\s*\(max-width:\s*1100px\)[\s\S]*\.overviewCategoryGrid\s*\{[^}]*grid-template-columns:\s*repeat\(2,/s);
  assert.match(css, /@media\s*\(max-width:\s*700px\)[\s\S]*\.overviewCategoryGrid\s*\{[^}]*grid-template-columns:\s*1fr/s);
});

test("market context exposes the grouped Garden Hoses entry", async () => {
  const context = await source("app/components/MarketContext.tsx");
  assert.match(context, /garden_hoses/);
  assert.match(context, /\/garden\/products/);
  assert.match(context, /categoryKey: "garden_hoses"/);
});
