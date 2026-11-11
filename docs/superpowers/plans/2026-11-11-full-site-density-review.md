# 全站宽屏密度与视觉审查实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 消除截图中首页主栏的纵向空白，并把同一套紧凑信息布局应用到全站主要工作区。

**Architecture:** 保留现有 WorkspaceShell、数据逻辑和 URL 状态，只调整展示层 CSS 与必要的页面布局钩子。首页使用 CSS Grid 区域把判断、信号和趋势重新排布，其他页面沿用现有组件并减少垂直间距。

**Tech Stack:** React、TypeScript、Vite/Vinext、现有 v2.css、Node test。

**Spec:** 用户提供的截图与“从代码和视觉层面全量审查网站，重点优化红框空白区域”的请求。

## Global Constraints

- 保留现有 API、数据库、历史数据、Pacific Time 和 URL 参数。
- 不改变评分、筛选阈值和数据缺失语义。
- 桌面宽屏优先压缩空白，移动端保持单列、触控目标和横向表格。
- 通过真实 Sites 发布，使用测试、lint、typecheck 和生产构建验证。

## Review Focus

- 首页判断卡与趋势卡高度不一致导致左侧留白，测试首页 Grid 区域结构。
- 桌面布局变化不能破坏 1100px 和 700px 断点，测试移动布局规则仍存在。
- 浅色顶栏的 Tab、焦点环和移动菜单需要保持可读性，测试颜色覆盖规则存在。
- 报告、市场、产品、榜单和 Garden 的卡片密度不能造成横向溢出，执行完整渲染测试。
- Sitelemetry 账户只提供有限安全审计，发布状态以 Sites 部署结果和本地验证为准。

### Task 1: 锁定宽屏密度布局

**Files:**
- Modify: `web/tests/workspace-layout.test.mjs`
- Modify: `web/app/v2.css`

- [ ] Add a failing CSS contract test for overview grid areas and light navigation.
- [ ] Run the focused test and verify it fails because the area contract is absent.
- [ ] Implement the desktop grid areas, compact spacing, light topbar, and matching mobile overrides.
- [ ] Run the focused test and the full Web test suite.

### Task 2: 全站密度与可读性回归

**Files:**
- Modify: `web/tests/ui-layout-built.test.mjs` when a regression assertion is needed.
- Modify: `web/app/v2.css` for route-level density rules.

- [ ] Run typecheck, lint, full tests, and production build.
- [ ] Inspect the diff for source-only changes and preserve generated build artifacts outside the commit.

### Task 3: Sites 发布与线上复核

**Files:**
- Sites source branch `main` through the existing Sites workflow.

- [ ] Push the verified source, save a version, deploy it, and poll to a terminal success state.
- [ ] Re-read the Site metadata and record the production version and URL.
- [ ] Report Sitelemetry scope limits and any browser verification that remains unavailable.
