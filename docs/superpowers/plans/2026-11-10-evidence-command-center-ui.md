# Evidence-first command center UI

## Goal

Implement the approved trend-led, three-column command-center layout across the dashboard shell, starting with the overview page and shared responsive rules. The redesign should make the current market judgment, trend evidence, and next actions visible together on wide screens while preserving existing data semantics, URL state, APIs, database/history, Pacific Time, and access behavior.

## Approach

- Reuse the existing `WorkspaceShell`, `DecisionHero`, `TrendPanel`, `EvidenceRail`, and `ActionDock` components instead of introducing a new UI dependency.
- Refactor only presentation composition and the shared `v2.css` layout tokens. Keep the existing server-side calculations and links intact.
- Give the overview a compact command-center canvas: hero/trend/evidence in a single upper band, a horizontal signal area, and a three-column lower evidence/action band.
- Remove the empty-height behavior from the trend panel and make the trend metrics the primary visual evidence on the dashboard.
- Keep all original query serialization and missing/error/empty-state wording; add only layout classes and accessible labels where required.
- Use wide-screen grid rules (1440–1920px) and collapse to two columns then one column below the existing responsive breakpoints.

## Tasks

1. Add a repository-local plan and inspect the current shell, overview composition, and CSS selectors.
2. Update shared shell/component classes and layout tokens for a wide three-column command center, compact vertical rhythm, visible evidence rail, and responsive mobile stacking.
3. Recompose the overview page so hero, trend metrics, signals, opportunities, brand movement, and market structure use the available width without duplicated core metrics or an empty trend canvas.
4. Apply the same density rules to shared workspace pages where they do not alter data behavior, while preserving existing route-specific controls and URL parameters.
5. Run TypeScript, lint, and production build; fix only regressions caused by this change.
6. Start a local production server and capture real Chromium previews at desktop and mobile sizes. Verify the overview renders with the expected URL context and no visible layout overflow; record any browser/tool limitations separately.
7. Review the diff, commit only the UI/plan changes, and report preview file paths plus validation results. Remote publishing remains a separate gate unless an authenticated publisher is available.

## Review focus

- No repeated core-metric row or oversized blank trend region.
- Existing Pacific market date, category, segment, report and product links remain intact.
- Error, empty, partial, and missing data continue to render distinctly.
- Keyboard focus and mobile touch targets remain usable.
