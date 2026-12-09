import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../app/', import.meta.url);
const source = async (path) => readFile(new URL(path, root), 'utf8');

test('shared command-center primitives exist with evidence and action regions', async () => {
  const names = ['WorkspaceShell.tsx', 'DecisionHero.tsx', 'TrendPanel.tsx', 'EvidenceRail.tsx', 'ActionDock.tsx', 'TimelinePanel.tsx'];
  const files = await Promise.all(names.map((name) => source(`components/${name}`)));
  for (const text of files) {
    assert.match(text, /export function/);
    assert.match(text, /aria-label|role=/);
  }
});

test('primary page groups use the structural workspace regions', async () => {
  const pages = await Promise.all([
    source('HomeClient.tsx'),
    source('market/MarketClient.tsx'),
    source('products/ProductsClient.tsx'),
    source('reports/ReportsClient.tsx'),
    source('analysis/AnalysisClient.tsx'),
    source('garden/opportunities/page.tsx'),
  ]);
  for (const text of pages) assert.match(text, /WorkspaceShell|DecisionHero|workspaceGrid/);
});

test('workspace CSS defines desktop three-column and mobile action layouts', async () => {
  const css = await readFile(new URL('../app/v2.css', import.meta.url), 'utf8');
  assert.match(css, /workspaceGrid/);
  assert.match(css, /workspaceEvidence/);
  assert.match(css, /workspaceActionDock/);
  assert.match(css, /@media\s*\(max-width:\s*700px\)/);
  assert.match(css, /\.container\s*\{[^}]*max-width:\s*(?:18|19)\d{2}px/s);
  assert.doesNotMatch(css, /\.dashboardTrendRail::before/);
});

test('overview uses the wide canvas instead of reserving a blank hero row', async () => {
  const css = await readFile(new URL('../app/v2.css', import.meta.url), 'utf8');
  assert.match(css, /\.overviewWorkspace \.workspaceMain\s*\{[^}]*grid-template-areas:\s*["']hero hero["']\s*["']signals trend["']\s*["']lower lower["']/s);
  assert.match(css, /\.overviewWorkspace \.workspaceMain > \.decisionHero\s*\{[^}]*grid-area:\s*hero/s);
  assert.match(css, /\.overviewWorkspace \.workspaceMain > \.signalSection\s*\{[^}]*grid-area:\s*signals/s);
  assert.match(css, /\.overviewWorkspace \.workspaceMain > \.trendPanel\s*\{[^}]*grid-area:\s*trend/s);
  assert.match(css, /\.topbar\s*\{[^}]*background:\s*rgba\(255,\s*255,\s*255/s);
});

test('overview renders one wide-screen metric rail without the legacy duplicate cards', async () => {
  const page = await source('HomeClient.tsx');
  assert.doesNotMatch(page, /MetricCard/);
  assert.doesNotMatch(page, /metricCardGrid/);
  assert.match(page, /label: "高优先级"/);
  assert.match(page, /label: "新入榜"/);
  assert.match(page, /label: "Top10"/);
  assert.match(page, /label: "波动"/);
});
