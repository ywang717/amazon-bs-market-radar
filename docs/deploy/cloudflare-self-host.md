# 自托管：把看板跑在自己的 Cloudflare 账号上

这套看板本来就是普通 Cloudflare Worker（vinext 构建产物），只需要一个 D1 数据库。
所以不续费 ChatGPT Plus 时，可以整站搬到自己的 Cloudflare 账号，Workers / D1 免费额度足够个人使用。

当前已部署（账号 `Warrenwangyihao@gmail.com's Account`）：

| 项目 | 值 |
| --- | --- |
| Worker | `amazon-bs-market-radar` |
| 地址 | https://amazon-bs-market-radar.warrenwyh.workers.dev |
| D1 | `amazon-bs-market-radar`（`c3137998-55cd-4b3b-b15e-ee002c0be9a5`） |
| 绑定 | `DB`（D1）+ `SYNC_SECRET`（secret） |
| 数据 | 2026-08-12 → 2026-11-10，87 个完整市场日 |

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

- **R2 未开启**：账号未激活 R2，所以没有 `REPORTS` 绑定，报告归档相关功能不可用
  （`/reports` 页面正常渲染但列表为空）。需要在 Cloudflare 控制台激活 R2 后，
  在 `CF_R2_BUCKET` 填一个桶名并重新部署。
- **IMAGES 未绑定**：`/_vinext/image` 会 500；站点目前没有使用 `next/image`，不影响页面。
- **数据新鲜度**：自托管库停在 2026-11-10，线上 chatgpt.site 已到 2026-12-07。
  需要重跑采集管线后再执行上面的同步命令。
- **网络**：`*.workers.dev` 在部分网络环境直连不通，需走代理（本机 Veee `127.0.0.1:15236`）。
  想要好记的域名可绑定自定义域名（zone 已在该账号下）。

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
