# 自托管：把看板跑在自己的 Cloudflare 账号上

这套看板本来就是普通 Cloudflare Worker（vinext 构建产物），只需要一个 D1 数据库。
所以不续费 ChatGPT Plus 时，可以整站搬到自己的 Cloudflare 账号，Workers / D1 免费额度足够个人使用。

当前已部署（账号 `Warrenwangyihao@gmail.com's Account`）：

| 项目 | 值 |
| --- | --- |
| Worker | `amazon-bs-market-radar` |
| 地址 | https://amazon-bs-market-radar.warrenwyh.workers.dev |
| D1 | `amazon-bs-market-radar`（`c3137998-55cd-4b3b-b15e-ee002c0be9a5`） |
| 绑定 | `DB`（D1）+ `REPORTS`（R2）+ `SYNC_SECRET`（secret） |
| R2 | `amazon-bs-market-radar-reports`（1,282 个报告 PDF） |
| 数据 | 2026-08-12 → 2026-12-07，116 个完整市场日 · 只保留总览里的 4 个榜单（高压清洗机、污水泵、高压清洗机配件、花园软管） |

## 部署

本地配置放在 `.local/cloudflare-deploy.env`（已 gitignore）：

```ini
CF_WORKER_NAME=amazon-bs-market-radar
CF_D1_NAME=amazon-bs-market-radar
CF_D1_ID=c3137998-55cd-4b3b-b15e-ee002c0be9a5
CF_R2_BUCKET=
CF_SYNC_SECRET_FILE=.local/cloudflare-sync-secret
```

```bash
# 构建 + 注入真实 D1/R2 绑定 + 部署 + 迁移 + 配置 SYNC_SECRET
scripts/deploy-cloudflare.sh

# 复用已有 dist，只重新部署
scripts/deploy-cloudflare.sh --deploy-only
```

脚本做的事：

1. `npm run build`（`web/`），产物在 `web/dist`
2. 把 `dist/server/wrangler.json` 里平台占位的 D1/R2 绑定换成真实资源，并补上 `migrations_dir`
3. `wrangler deploy`
4. 校验 schema：为空则 `d1 migrations apply`；已有表则把迁移补记到 `d1_migrations`（避免表已存在导致重放失败）
5. 读取 `.local/cloudflare-sync-secret` 上传 `SYNC_SECRET`

首次需要 `npx wrangler login`（OAuth 登录 Cloudflare）与 `npx wrangler d1 create <name>`。

## 灌数据

看板数据靠抓数管线 POST `/api/sync/v1/bundles`（`Authorization: Bearer <SYNC_SECRET>`）。
本地每个采集日目录里已经带 `dashboard-sync-bundle.json`：

```bash
SYNC_PROXY=http://127.0.0.1:15236 \
  scripts/sync-bundles-to-host.sh https://amazon-bs-market-radar.warrenwyh.workers.dev
```

注意：`var/amazon-bestsellers-pacific-v2/2026-09-11`、`2026-09-12` 两个本地 bundle 本身有
`productMetadata` 与 `observations` ASIN 不一致的问题，接口会拒收（400），与托管环境无关。

## 已知限制

- **需要 Workers Paid 计划**：免费计划每个请求只有 10ms CPU，页面每次渲染都会把全部
  observations 读出来做分析，实测无论保留多少天都会触发 `503 error code: 1102`
  （Worker 超 CPU 时间）：

  | 保留数据 | observations | 结果 |
  | --- | --- | --- |
  | 116 天（全量） | 34,620 | 所有页面 503 |
  | 30 天 | 16,050 | `/`、`/market`、`/products` 仍 503 |
  | 14 天 | 7,560 | `/products`、`/rankings` 仍 503 |
  | 7 天 | 3,780 | `/`、`/products`、`/rankings`、`/analysis` 仍 503 |

  结论：缩减历史并不能让免费额度跑起来，瓶颈是每次请求的整表加载与计算。
  升级 Workers Paid（$5/月，独立于 ChatGPT Plus）后单请求 CPU 上限 30s，即可渲染全量数据。
  D1 读取按行计费，一次全量渲染约 7 万行读取，个人使用费用可忽略。
  注意：分批/分天导入数据不改变这个限制——限额发生在**读取渲染**时，而不是导入时。
  数据已恢复为全量（116 天），升级后无需重新导入。
- **IMAGES 未绑定**：`/_vinext/image` 会 500；站点目前没有使用 `next/image`，不影响页面。
- **网络**：`*.workers.dev` 在部分网络环境直连不通，需走代理（本机 Veee `127.0.0.1:15236`）。
  想要好记的域名可绑定自定义域名（zone 已在该账号下）。

## 从线上站点搬数据（已执行）

2026-12-08 已把 chatgpt.site 上的全量数据搬到自托管库，两库行数一致：

| 表 | 行数 |
| --- | --- |
| snapshots | 116（2026-08-12 → 2026-12-07） |
| category_days / category_capture_receipts | 1,155 / 1,155 |
| observations / observation_discounts | 34,620 / 34,620 |
| product_metadata | 1,586 |
| analysis_reports | 1,350 |
| seller_intelligence_reports | 507 / 1,350 |
| reports（PDF 索引）+ R2 对象 | 1,282 / 1,282 |
| market_sync_guard | 1 |

搬迁方式：

1. 小表（snapshots、category_days、receipts、product_metadata、analysis_reports 等）
   用 Sites MCP 的 `sites_read_database_table_rows` 分页读出（`offset` 上限 10,000）。
2. `observations` 超过分页上限，改为按「市场日 + 品类」调用线上公开接口
   `/api/public/rankings?category=…&date=…`（1,155 个组合）重建。
3. `seller_intelligence_reports` 的 `content_json` 被 MCP 的模型投影截断，
   改用线上 `/api/public/seller-intelligence/<key>` 取完整 JSON；其中 843 条
   garden 品类报告在该接口返回 404（当前构建的市场上下文不支持这些品类），故未导入。
4. 报告 PDF：从线上 `/api/public/reports/<key>` 下载后回灌到
   `POST /api/sync/v1/reports`，同时写入 R2 与 `reports` 表。
5. 用 `wrangler d1 execute --file` 分批导入；单条 SQL 语句按字节计不能过大，
   超长 `content_json` 需拆成 `INSERT` + 多次 `UPDATE … || '分片'`（`SQLITE_TOOBIG`）。

## 与 chatgpt.site 的关系

两条发布链路用的是**同一份 `web/dist` 构建产物**：

- `scripts/publish-site.sh` → 发到 `amazon-bs-market-radar-pacific.warrenwangyihao.chatgpt.site`
- `scripts/deploy-cloudflare.sh` → 发到 `amazon-bs-market-radar.warrenwyh.workers.dev`

互不影响。ChatGPT Plus 到期后，前者失效，后者继续可用。

## 下线 / 回滚

```bash
npx wrangler delete --name amazon-bs-market-radar          # 删除 Worker
npx wrangler d1 delete amazon-bs-market-radar             # 删除数据库（会丢数据）
```

改动前可用 `wrangler deployments list` 查看历史版本，`wrangler rollback` 回退到上一个 Worker 版本。

## 免费计划的实测结论（2026-12-08）

为了在免费计划上跑起来，做了两件事：

1. **按用户要求只保留总览的 4 个榜单**（其余 14 个 garden 品类数据已删除），
   数据量从 34,620 条 observations 降到 11,220 条；
2. `lib/d1.ts` 的 `ensureSchema` 改为每个 isolate 只执行一次（原来每个请求都跑一遍
   20 多条 DDL），明显降低了单请求 CPU。

效果：失败率从约 37% 降到约 12–17%，但仍然不稳定——同一批页面里会随机出现
`503 error code: 1102`，而且**与数据量关系不大**（把历史砍到 60 天、30 天、7 天，
失败率并没有下降）。说明瓶颈是「每次请求的整表计算 + RSC 渲染」本身，而不是行数。

结论：免费计划（单请求 10ms CPU）无法稳定承载这个看板。
要在自托管上稳定运行，选择：

- **Workers Paid（$5/月）**：单请求 CPU 上限 30s，页面稳定，全量数据也能跑（数据可再用
  `wrangler d1 execute --file` 从 `/tmp/d1-full-backup.sql` 或 `var/` 里的 bundle 恢复）。
- **预计算缓存改造**：把看板数据在本地（Mac 上，无 CPU 限制）算好，写进 KV/R2，
  Worker 只读取并渲染。可以继续免费，但要改数据层 + 增加缓存写入接口，工作量约 1 天。

## 每日自动发布（macOS launchd）

`~/Library/LaunchAgents/com.amazonbs.publish.plist` 每天 10:00 调用
`scripts/Publish-MacosDashboard.sh`，该脚本现在按 `.local/dashboard-targets.txt`
逐个目标发布：

```
# <name> <url> <secret-file> [optional]
cloudflare  https://amazon-bs-market-radar.warrenwyh.workers.dev/  .local/cloudflare-sync-secret
chatgpt-site https://amazon-bs-market-radar-pacific.warrenwangyihao.chatgpt.site/ .local/dashboard-sync-secret optional
```

- `optional` 的目标失败只记日志、不影响任务退出码（ChatGPT 套餐到期后 chatgpt.site 就不会再拖垮任务）。
- 未创建该文件时回退到原来的单目标（chatgpt.site），老环境不受影响。
- 脚本用 `pwd -P` 解析项目根目录，避免 `Documents → Projects` 符号链接导致
  `SnapshotPath does not match the receipt snapshot`。
- 代理沿用 macOS 系统代理（launchd 不继承终端变量）。

同步接口新增 `SYNC_ALLOWED_CATEGORIES` 环境变量（`.local/cloudflare-deploy.env` 配置，
部署脚本写入 Worker vars）：Worker 只落库白名单里的品类，并按白名单大小计算快照完整度。
自托管 Worker 配的是四个总览榜单，所以每天新数据进来也只有 4 个品类（120 条/天）；
chatgpt.site 没有这个变量，仍然全量。

## 每日采集范围与可选庭院补采

- **每日主采集只抓 4 个榜单**：`Start-Amazon-BS-macos.sh` 默认导出
  `AMAZON_BS_SOURCES_CONFIG=config/best-sellers-sources.primary.json`，
  `Collect-BestSellers.ps1` 在未显式传 `-ConfigPath` 时读取该变量。
  清单：pressure_washers、sump_pumps、pressure_washer_accessories、garden_hoses。
- **发布成功后尝试庭院与花园**：`Publish-MacosDashboard.sh` 在所有目标发布成功后调用
  `scripts/Update-GardenContent.sh`（可用 `AMAZON_BS_SKIP_GARDEN=1` 跳过）：
  1. 用 `config/best-sellers-sources.garden.json`（patio_lawn_garden + 13 个 garden_*）
     采集到 `.local/garden-capture/` 临时目录；
  2. 把品类合并进当天的正式快照，重新登记回执；
  3. 再发布到所有目标（chatgpt.site 全量；自托管 Worker 按白名单只留 4 个榜单）。
- **额度失败即停**：如果这次发布出现 `503` / `error code: 1102` / quota 之类的主机额度报错，
  脚本会还原主快照、重新登记回执，并写入 `.local/garden-update-disabled.json`，
  之后每日任务直接跳过庭院采集。删除该文件即可重新启用。
  采集失败（例如 Amazon 反爬）不会触发禁用，第二天继续尝试。

## 价格 100 倍错误（2026-12-08 修复）

**现象**：Amazon 有时把价格节点渲染成 `$34900`（丢了小数点），下游按整美元解析就变成 `$34,900.00`，
看板把它当异常价格（⚠）并算出离谱的价差。

**修复**：

1. 采集端（`scripts/python/collect_best_sellers.py`）
   - 价格改为从 `.a-price-whole` + `.a-price-fraction` 结构化拼接，必要时回退 `.a-offscreen`；
   - 新增 `_normalize_price_text`：纯数字（无小数点/千分位）且 ≥5 位的价格按「分」还原，
     `$34900 → $349.00`，其它形式保持原样。
2. 历史数据（`scripts/python/repair_prices.py`）
   - 扫描 `var/amazon-bestsellers/*`，候选值需与同 ASIN 其它日期的价格中位数吻合（0.3–3 倍）才改写，
     避免把真正上千美元的商品改错；
   - `--apply` 会把改动过的日期写到 `.local/price-repair-days.txt`。
3. 重新下发（`scripts/Repair-DashboardPrices.sh`）
   - 对改动的日期重新登记回执、重建 sync bundle 并推送到目标；
   - 自托管 Worker 因批量重灌会触发一次 500，改为直接 SQL 更新 D1（仅 4 个榜单品类）。

**本次结果**：本地快照修复 221 条价格（41 个市场日）；Worker 库已无 > $3000 的价格；
chatgpt.site 已重发 21 个完整市场日（其余 20 个是本地 PARTIAL 采集日，抽查其线上价格本身正常）。

## 2026-12-09：未上传的原因与修复

**现象**：12-09 08:00 采集失败（4/18 品类 `NOT_COLLECTED`，0 条观测），因此没有新数据可发布。

**原因**：出口 IP 在东京，Amazon 把页面切到中文/日元（`/-/zh/`、`JPY 27,211`），
页面结构与价格字段随之变化，采集器判定为无效抓取；同时价格会变成 `JPY 27,211` 这类非 USD 文本。

**修复**（`scripts/python/collect_best_sellers.py`）：

- 浏览器上下文固定 `locale=en-US`、`Accept-Language: en-US`、`timezone_id=America/Los_Angeles`，
  并预置 `i18n-prefs=USD`、`lc-main=en_US` cookie，强制走美国站、美元价格；
- `_normalize_price_text` 遇到 `JPY/CNY/EUR/GBP/¥/€/£` 直接判为无效价格，避免把外币当美元入库。

**同时**：因为 `CaptureReceipt` / `SyncBundle` 都会按 `config/category-registry.json` 校验，
「每日只抓 4 个榜单」的裁剪配置会被判为「与注册表不匹配」，所以定时任务恢复为全量采集；
自托管 Worker 仍然通过 `SYNC_ALLOWED_CATEGORIES` 只保留 4 个榜单（性能不变），
garden 补采改为可选（`AMAZON_BS_GARDEN_PASS=1`），默认不再重复抓取。

## 静态预渲染（解决免费额度 1102）

免费计划单请求 10ms CPU 装不下整页 RSC 渲染，所以改成「本地渲染 + KV 分发」：

1. `scripts/Prerender-DashboardPages.sh`
   - `wrangler d1 export` 导出线上库 → 灌进临时本地 D1（不影响开发数据）
   - 本地 `wrangler dev --local` 起服务（本机 CPU 不受限）
   - 渲染 72 个页面：9 条路由 ×（默认 / 4 个榜单 × machines|all）
   - 上传到 KV 命名空间 `PREGEN`，key 形如 `page:/market?category=pressure_washers&segment=machines`
2. `worker/index.ts` 在 SSR 前先查 KV：
   - 命中直接返回 HTML（`x-pregen: 1`，一次 KV 读取）
   - 未命中先按「去掉 date/view/window/signal_level 等易变参数」再查一次
   - `?__rsc` 请求、`/api/*`、`/_next/*` 不拦截
3. 每日发布成功后自动跑一次预渲染（`AMAZON_BS_SKIP_PRERENDER=1` 可跳过）。

实测：8 个主页面 × 6 轮 = 48 次请求，**0 次 1102，全部由 KV 命中**。
局限：产品详情页（`/products/<ASIN>`）和客户端 RSC 跳转仍走 SSR，偶尔可能 1102；
需要的话可以再扩预渲染清单，或升级 Workers Paid。

## 客户端渲染迁移（方案 B，进行中）

免费额度下无法在请求里做 SSR，目标是把数据变成静态资产、页面在浏览器里渲染：

1. **数据层（已实现）**：`scripts/export_client_data.py` 用线上 D1 的本地副本
   导出 `/api/public/overview` 与各品类 `/api/public/rankings`，写到
   `web/dist/client/data/*.json`，随 `wrangler deploy` 作为静态资产发布（走 ASSETS，不占 KV 写额度）。
2. **待完成**：把 `app/page.tsx`、`app/market`、`app/products`、`app/brands`、
   `app/rankings`、`app/reports`、`app/analysis`、`app/insights` 改为客户端组件，
   从 `/data/*.json` 取数并用现有 UI 组件渲染；站内链接改为整页跳转。
3. 完成后 Worker 不再需要请求期 SSR，免费额度即可支撑，且交互不再依赖 KV 预渲染。

## 客户端渲染（首页已切换）

首页 `app/page.tsx` 现在是轻量服务端壳（只输出加载占位），真正的数据在浏览器端：
`app/HomeClient.tsx` 从 `/data/*.json` 拉取快照/榜单日/观测/元数据，
用 `lib/client-store.ts` 组装成 `DashboardStore`，再调用与原来完全相同的
`loadLiveDashboard({ store })` 与全部 UI 组件渲染。

- `lib/live-dashboard-data.ts` 不再直接 import `cloudflare:workers`，
  改为 `registerDefaultDashboardStore()` 注入；
- 服务端页面改从 `lib/server-dashboard.ts` 引用（它在 Worker 侧注册 D1 store）。

发布顺序必须是：**build → export_client_data.py → deploy --deploy-only**
（`npm run build` 会清空 `dist/client/data`）。

## 客户端渲染完成（2026-12-09）

九个页面（总览、市场、产品、品牌、榜单、报告、分析、数据状态、产品详情）全部改为
「轻量服务端壳 + 浏览器渲染」：

- 数据来自 `/data/*.json` 静态资产（`scripts/export_client_data.py` 从线上 D1 导出）
- 页面组件 `*Client.tsx` 复用原有 `loadLiveDashboard` / `loadLiveProduct` 与全部 UI 组件
- Worker 侧的 D1 访问通过 `registerDefaultDashboardStore` + `registerWorkerDb` 注入，
  浏览器包不再引用 `cloudflare:workers`
- 旧的 KV 预渲染路径已删除（`PREGEN` 绑定、prerender 脚本）

每日流程：`采集 → 发布 → scripts/Refresh-ClientData.sh（导出 JSON + 部署资产）`

验证：9 条路由 + 1 个历史日期深链全部无 JS/HTTP 错误；市场页
「两日比较 / 区间分析 / 单日 / 切换品类」状态与 URL 均正确更新。

## 每日数据更新监控

`com.amazonbs.monitor`（launchd，每天 12:00）调用 `scripts/Monitor-DashboardData.sh`：

1. 读取最新本地采集日（有回执的日期）、线上 D1 `/api/health` 的 `latest_data_date`、
   以及页面实际渲染的 `/data/snapshots.json` 最新日期；
2. 三者一致 → 记 OK 并退出；
3. 不一致时按顺序修复：
   - D1 落后 → 重新发布该日（`Publish-MacosDashboard.sh`）
   - 客户端 JSON 落后 → 重新导出并部署资产（`Refresh-ClientData.sh`）
   - 仍落后 → 跑完整每日流水线（`Start-Amazon-BS-macos.sh -Mode DailyAuto`）再发布
4. 每次结果写入 `var/scheduler/monitor.log`。

手动执行：`scripts/Monitor-DashboardData.sh`（设置 `DASHBOARD_URL` / `DASHBOARD_PROXY` 可覆盖默认站点与代理）。
