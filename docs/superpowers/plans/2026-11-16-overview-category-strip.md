# 总览四榜单横向概览实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在总览页同屏展示高压清洗机、水泵、高压清洗机配件和花园软管四个已监控榜单，同时保留当前主榜单判断和 URL 语义。

**Architecture:** 复用 `loadLiveDashboard` 同一次读取生成的总览专用 `overviewCategoryRows`，在现有总览主判断下增加只读摘要卡区域。每张卡片使用四类共同有效市场日，主榜单链接保留 `category`、`segment`、`date`，花园软管链接进入 Garden 产品监控筛选页，不把四类合并成新的市场判断。

**Tech Stack:** Next.js/React Server Components、现有 `v2.css`、Node 测试脚本、TypeScript。

**Spec:** `docs/superpowers/specs/2026-11-16-overview-category-strip-design.md`

## Global Constraints

- 不修改公共 API、数据库结构、评分规则、历史数据或 Pacific Time 语义。
- 保留当前 URL 中的 `date`、`category`、`segment` 及已有总览入口。
- 缺失值显示 `—` 或明确状态，不补造数据。
- 不混合四个榜单的信号、趋势或商机评分。

## Review Focus

- 请求分类只有一个时，主判断仍只基于当前 URL 分类。由总览渲染回归测试覆盖。
- 四个分类中某一类缺少比较日时，摘要卡仍显示榜单和缺失值。由总览状态测试覆盖。
- 跨分类卡片跳转不能继承当前分类。由 URL 序列化断言覆盖。
- 1100px 和 700px 以下不能出现横向溢出。由布局静态测试覆盖。
- 花园软管未出现在旧数据时，卡片应显示空状态而不隐藏其他榜单。由渲染测试覆盖。

### Task 1: 总览四榜单摘要渲染

**Files:**
- Modify: `web/app/page.tsx`
- Test: `web/tests/rendered-html.test.mjs` or the existing overview render fixture

**Interfaces:**
- Consumes: `DashboardView.overviewCategoryRows`, `resolveSegmentForCategory`, `serializeMarketContext`
- Produces: `.overviewCategoryGrid` containing four cards for `pressure_washers`, `sump_pumps`, `pressure_washer_accessories`, and `garden_hoses`

- [ ] **Step 1: Write the failing render assertions**

Assert that the overview output includes the four Chinese labels, one shared market date, each card's sample count/Top1/status fields, and a cross-category link containing the target `category` and `date`.

- [ ] **Step 2: Run the focused test and confirm it fails**

Run the existing overview render test command from `web/package.json`. Expected failure is missing four-category labels or `.overviewCategoryGrid`.

- [ ] **Step 3: Add the fixed category summary mapping in `web/app/page.tsx`**

Keep `rawCategory` and all current signal calculations unchanged. Derive the four rows from the total overview rows, choose their latest shared valid market date, map each row to a compact summary, and render the grid after `TrendPanel`. Use `resolveSegmentForCategory("overview", row.key)` and `serializeMarketContext` for primary categories. Route `garden_hoses` to `/garden/products?categoryKey=garden_hoses` because grouped Garden categories are not main market contexts.

- [ ] **Step 4: Run the focused test and confirm it passes**

Run the same overview render test command. Expected result is PASS with all four labels and target links.

- [ ] **Step 5: Commit the rendering change**

```bash
git add web/app/page.tsx web/tests/rendered-html.test.mjs
git commit -m "feat: show monitored categories on overview"
```

### Task 2: Responsive four-column layout

**Files:**
- Modify: `web/app/v2.css`
- Test: `web/tests/workspace-layout.test.mjs` or `web/tests/ui-layout-built.test.mjs`

**Interfaces:**
- Consumes: `.overviewCategoryGrid` and `.overviewCategoryCard` class names from Task 1
- Produces: four columns on wide screens, two columns at the existing medium breakpoint, one column on narrow screens

- [ ] **Step 1: Write the failing layout assertions**

Assert that the stylesheet contains `.overviewCategoryGrid`, the four-column base rule, and explicit medium/narrow breakpoint rules.

- [ ] **Step 2: Run the focused layout test and confirm it fails**

Run the existing workspace layout test command. Expected failure is the missing grid class or breakpoint rule.

- [ ] **Step 3: Add the responsive rules**

Use the existing spacing, border, card, and typography tokens. Keep the cards compact and allow long product/category names to wrap. Set `grid-template-columns` to four columns by default, two columns at the medium breakpoint, and one column at the narrow breakpoint.

- [ ] **Step 4: Run the focused layout test and confirm it passes**

Run the same layout test command. Expected result is PASS.

- [ ] **Step 5: Commit the layout change**

```bash
git add web/app/v2.css web/tests/workspace-layout.test.mjs
git commit -m "style: add responsive overview category grid"
```

### Task 3: Full verification

**Files:**
- No additional source files unless a test exposes a regression.

- [ ] **Step 1: Run typecheck**

Run `npm run typecheck` from `web`. Expected result is exit 0.

- [ ] **Step 2: Run lint and the complete Web test suite**

Run `npm run lint` and `npm test` from `web`. Expected result is exit 0 with no regressions.

- [ ] **Step 3: Run the production build**

Run `npm run build` from `web`. Expected result is exit 0.

- [ ] **Step 4: Inspect the final diff and status**

Confirm only the design/plan docs, overview rendering, responsive styles, and targeted tests changed. Keep existing unrelated user modifications untouched.
