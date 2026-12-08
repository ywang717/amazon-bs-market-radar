# 发布站点：不依赖 Codex 的一条命令

站点 `amazon-bs-market-radar-pacific.warrenwangyihao.chatgpt.site` 的发布不再需要 Codex 桌面版/网页版 agent。
Codex 应用里的“发布站点版本”对话只负责调用官方 Sites 连接器，我们可以直接用同一套官方 MCP 接口完成发布。

## 原理

`POST https://chatgpt.com/backend-api/codex/apps` 是 Codex 应用使用的 `codex-connectors-mcp`（JSON-RPC），
其中 `sites_*` 工具就是发布链路：

| 步骤 | 工具 | 作用 |
| --- | --- | --- |
| 1 | `sites_create_source_repository_write_credential` | 换取站点 Git 仓库的短期写权限 |
| 2 | （git push） | 把 `web/` 源码快照推到站点仓库的 `main` |
| 3 | `sites_save_site_version` | 用 `commit_sha` + 打包好的 `dist/` tar 生成新版本 |
| 4 | `sites_deploy_site_version` | 发布到站点当前访问范围（不改变权限） |
| 5 | `sites_get_deployment_status` | 轮询部署结果 |

认证复用 Codex 已登录的凭证 `~/.codex/auth.json`，token 只存在于进程环境，不写仓库、不写 git config。

## 用法

```bash
# 只读检查：当前站点信息 + 最近版本
scripts/publish-site.sh --check

# 完整发布：构建 web/ → 推源码 → 上传归档 → 保存版本 → 部署 → 校验线上
scripts/publish-site.sh --confirm

# 已经构建过 dist/，跳过 npm run build
scripts/publish-site.sh --confirm --skip-build
```

前置条件：

- 网络可访问 `chatgpt.com`；默认走 Veee 的 HTTP 代理 `http://127.0.0.1:15236`，
  可用 `SITES_PROXY=...` 覆盖。Veee 需处于「代理模式」（全局/TUN 模式下本地代理端口可能不再转发）。
- `~/.codex/auth.json` 中的 access token 未过期（约 10 天有效）；过期后用 `codex login` 刷新。

## 关键约束

- **归档结构**：tar 必须以 `dist/` 为根（`tar -cf site-dist.tar -C web dist`），
  平台校验器只认 `dist/server/index.js` 这类路径；直接打包 `dist` 里的内容会被拒绝。
- **commit_sha**：必须是站点仓库 `main` 分支 HEAD 的完整 SHA，且归档要从同一份源码构建。
- **不改权限**：不要使用 `publish_on_push`（会要求 owner-only 访问），也不调用 `sites_update_site_access`；
  `sites_deploy_site_version` 只发布到站点当前受众。
- **数据安全**：发布只替换 Worker 代码与静态资源，D1/R2 数据、环境变量（`SYNC_SECRET`）保持不变。

## 回滚

```bash
# 列出历史版本，挑一个 version_id 重新部署
scripts/publish-site.sh --check
# 或直接调用工具
# sites_deploy_site_version {"project_id":"appgprj_...","version_id":"appgprj_...~appgver_..."}
```

## 本次发布记录

- 版本 43：`appgver_5c4da50c54688191b1bcfa1c0052625e`
- 部署：`appgdep_6b17b7eb7bd88191b0e67d58764d730e`（`status=succeeded`）
- 源码 commit（站点仓库）：`e31652e67e7ff9836adf0eaf9b597224e6af8e3c`
- 校验：线上首页返回 `每日简报`，不再出现旧文案 `Daily Brief`；`access_mode` 仍为 `public`
