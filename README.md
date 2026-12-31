# Notion Astro Blog

这是一个基于 Astro SSR、Cloudflare Workers、R2 和 Notion API 的个人博客实现。Notion 负责内容管理，Worker 负责定时同步，R2 保存文章缓存，Astro 负责页面、路由、SEO、RSS 和 API 渲染。

## 功能

- Cloudflare Worker Cron 定时增量同步 Notion Database
- R2 持久化文章缓存，页面请求时读取最新缓存
- 支持首页、文章详情、分类、标签、归档
- 内置 Notion 常用 block 渲染：段落、标题、图片、代码、引用、callout、todo、toggle、bookmark、equation 等
- 内置站内 AI Agent 对话助手（替代顶部搜索框，支持 OpenAI 兼容中转站流式对话、站内文章检索与当前文章总结）
- 动态生成 `/feed.xml`、`/sitemap.xml`、`/robots.txt` 和 `/llms.txt`
- GEO（生成式引擎优化）支持：JSON-LD 结构化数据（`BlogPosting`、`WebPage`、`BreadcrumbList`、`WebSite`、`ProfilePage`）、完整 Open Graph / Twitter 卡片元数据、RSS 全文输出
- Worker 代码部署后，文章更新不需要重新部署

## Notion Database 字段

建议按以下字段创建 Notion Database：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| Title | Title | 文章标题 |
| Slug | Rich text | 文章别名或备用路径，例如 `hello-astro` |
| abbrlink | Rich text 或 Number | 详情页 URL ID，例如 `2915`，生成 `/2915.html` |
| Status | Status 或 Select | `Published`、`发布`、`已发布` 会被发布 |
| Date | Date | 发布时间 |
| Category | Select | 分类 |
| Tags | Multi-select | 标签 |
| Cover | 页面封面 | 文章封面，直接读取 Notion page cover |
| Summary | Rich text | 摘要 |
| SEO Title | Rich text | SEO 标题 |
| SEO Description | Rich text | SEO 描述 |

## 开发

```bash
npm install
cp .env.example .env
npm run dev
```

`.env` 中填写：

```bash
NOTION_TOKEN=secret_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
NOTION_DATABASE_ID=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
SITE_URL=https://bmqy.net
SITE_TITLE=你的博客名
SITE_DESCRIPTION=你的博客描述
SITE_KEYWORDS=关键词1,关键词2,关键词3
SITE_LOGO=/logo.svg
SITE_FAVICON=/favicon.ico
SITE_THEME=blue
SITE_AUTHOR=bmqy
SITE_AUTHOR_BIO=记录技术折腾、工具实践和日常思考。
SITE_SINCE=2026
SITE_ICP=京ICP备xxxxxxxx号
POSTS_PER_PAGE=8
NOTICE_CATEGORY=未分类
CONTACT_QQ=
CONTACT_EMAIL=
CONTACT_GITHUB=https://github.com/yourname
CONTACT_TELEGRAM=@yourname
RESTFUL_ENABLE=true
RESTFUL_PAGE_SIZE=10
RESTFUL_SWIPERS=hello-astro,another-post
GOOGLE_ANALYTICS_ID=G-XXXXXXXXXX
GOOGLE_ADSENSE_ENABLE=false
GOOGLE_ADSENSE_CLIENT=ca-pub-xxxxxxxxxxxxxxxx
GOOGLE_ADSENSE_SLOT=xxxxxxxxxx
GOOGLE_ADSENSE_RELATIONSHIP=DIRECT
GOOGLE_ADSENSE_SELLER_ID=f08c47fec0942fa0
NOTION_TIMEOUT_MS=180000
AI_AGENT_ENABLE=true
AI_BASE_URL=https://your-relay.example.com/v1
AI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
AI_MODEL=gpt-4o-mini
AI_FALLBACK_MODELS=
AI_MODELS_FROM_UPSTREAM=true
AI_AGENT_NAME=
AI_SYSTEM_PROMPT=
AI_MAX_TOKENS=1500
AI_TIMEOUT_MS=45000
AI_RATE_LIMIT_RPM=12
```

需要把 Notion Database 分享给你的 Notion Integration，否则 API 无法读取。当前部署环境是静态资源 Worker，`NOTION_TOKEN`、`NOTION_DATABASE_ID`、`SYNC_SECRET` 和 `NOTION_TIMEOUT_MS` 应配置在 Cloudflare 的构建时环境变量中；Worker 会在构建时把这些服务端配置注入同步代码，不会输出到浏览器静态资源。页面配置项也可以放在构建时环境变量中。`SITE_LOGO` 控制页头和作者头像使用的 Logo，支持站内路径或完整图片 URL，留空则使用站点默认 Logo；`SITE_FAVICON` 控制浏览器标签页图标，默认为 `/favicon.ico`；`SITE_AUTHOR` 和 `SITE_AUTHOR_BIO` 控制首页侧边栏和关于页作者信息；`SITE_THEME` 控制站点主题配色，可选 `mint`、`blue` 或 `pixel`（像素清居）；`SITE_SINCE` 控制页脚版权起始年份和运行天数，`SITE_ICP` 控制页脚 ICP 备案号展示，留空则不展示；`POSTS_PER_PAGE` 控制首页、分类页和标签页每页显示的文章数量；`NOTICE_CATEGORY` 控制首页提示条随机展示哪个分类中的文章纯文本内容；`CONTACT_QQ`、`CONTACT_EMAIL`、`CONTACT_GITHUB`、`CONTACT_TELEGRAM` 控制右下角悬浮联系按钮，留空则不展示对应按钮。

RESTful API 默认开启，提供 `/api/recent.json`、`/api/search.json`、`/api/swiper.json`、`/api/articles/[slug].json` 和 `/api/posts/[page].json`。`RESTFUL_ENABLE=false` 可关闭接口，`RESTFUL_PAGE_SIZE` 控制最近文章和分页接口的数量，`RESTFUL_SWIPERS` 使用逗号分隔需要返回的文章 `slug`。

AI Agent 助手已替换页头原搜索入口（支持 `Ctrl K` / `Cmd K` 快捷键打开），后端通过 `/api/agent` 代理请求 OpenAI 兼容中转站接口，不会向浏览器暴露 API Key：
- `AI_BASE_URL`：中转站地址（填根域名、`/v1`、`/v1/chat/completions` 或 `/v1/responses` 均可自动兼容；当模型要求使用 OpenAI Responses API `/v1/responses` 时会自动切换并记住协议）
- `AI_API_KEY`：中转站 API Key（推荐在 Cloudflare Workers Secrets 中配置）
- `AI_MODEL`：主模型名，默认 `gpt-4o-mini`；也支持直接用逗号配置多个模型按顺序自动 Fallback（例如 `deepseek-chat,gpt-4o-mini`）
- `AI_FALLBACK_MODELS`：可选，逗号分隔的备用模型列表，主模型返回异常或超时时自动依次切换
- `AI_MODELS_FROM_UPSTREAM`：默认 `true`，后端自动拉取中转站 `/v1/models` 列表追加到 Fallback 候选队列中，故障模型会自动临时冷却跳过；设为 `false` 则仅在 `AI_MODEL` / `AI_FALLBACK_MODELS` 内切换
- `AI_AGENT_ENABLE`：设为 `false` 可隐藏页头入口并关闭 `/api/agent`
- `AI_AGENT_NAME` / `AI_SYSTEM_PROMPT`：可选自定义助手名称与附加提示词
- `AI_MAX_TOKENS` / `AI_TIMEOUT_MS` / `AI_RATE_LIMIT_RPM`：可选控制单次回复上限、超时毫秒数及单 IP 每分钟限流次数

Google Analytics 4 通过 `GOOGLE_ANALYTICS_ID` 配置测量 ID；填写后会在所有页面加载 `gtag.js` 并发送页面浏览统计。Google Ads 通过 `GOOGLE_ADSENSE_CLIENT`、`GOOGLE_ADSENSE_SLOT` 配置发布者 ID 和文章末尾广告位，`GOOGLE_ADSENSE_ENABLE=false` 可关闭广告。启用 AdSense 后会自动生成 `/ads.txt`，`GOOGLE_ADSENSE_RELATIONSHIP` 和 `GOOGLE_ADSENSE_SELLER_ID` 控制授权销售声明。未填写必要 ID 时不会输出对应的第三方脚本。

本地开发和生产请求都从 R2 绑定读取内容。Cloudflare 每 30 分钟创建一个 `NotionContentSyncWorkflow` 实例；Workflow 每批最多拉取 10 篇新增或 `last_edited_time` 发生变化的文章正文 blocks，批次之间等待 10 秒，并对临时错误自动重试，直到本轮同步完成。首次同步或 R2 没有缓存时也由同一个 Workflow 分批完整拉取，全部批次完成后才替换正式缓存。下线或取消发布的文章会从 R2 缓存中移除。部署 Worker 后，文章更新不需要重新构建或重新部署。

## 构建

```bash
npm run build
```

## 部署到 Cloudflare Workers

先创建与 `wrangler.jsonc` 中名称一致的 R2 bucket：

```bash
npx wrangler r2 bucket create notion-astro-content
```

配置构建时环境变量：

在 Cloudflare Workers Builds 的项目设置中配置：

- `NOTION_TOKEN`
- `NOTION_DATABASE_ID`
- `SYNC_SECRET`
- `NOTION_TIMEOUT_MS`（可选，默认 `180000`）

部署 Worker：

```bash
npm run build
npx wrangler deploy
```

## 缓存与部署注意事项

- Worker 会对所有 `text/html` 页面响应设置 `Cache-Control: no-store, no-cache, must-revalidate` 和 `CDN-Cache-Control: no-store`，避免部署后仍返回旧 HTML 而引用到新版哈希 CSS/JS，导致页面样式错乱。
- `/_astro/*` 由 Astro 生成带内容哈希的文件名，并设置为长期 `immutable` 缓存；发布新版本时哈希会变化，不需要手动处理。
- 不要在 Cloudflare 控制台给首页、文章页、分类页等 HTML 路由配置 `Cache Everything` 或 Edge Cache TTL；如需额外保险，可用 Cache Rules 对 HTML 路径设置 Bypass cache。
- 建议把 Cloudflare 的 Browser Cache TTL 设为 `Respect Existing Headers`，避免 CDN 覆盖 Worker 返回的缓存策略。
- 如果历史版本已经缓存过旧 HTML，发布修复后在 Cloudflare 控制台执行一次 Purge Cache（或只清理对应 HTML URL）；之后 HTML 为 `no-store`，不会再出现此问题。
- 部署后可用下面的命令确认缓存状态，HTML 不应出现 `cf-cache-status: HIT`：

```bash
curl -I https://bmqy.net/2915.html
```

首次部署后，第一次访问首页、文章页、分类页或 API 时，Worker 会发现 R2 没有 `notion/content.json`，自动执行一批 Notion 同步；之后由每 30 分钟创建的 Workflow 实例在同一次任务中继续完成所有批次。因此不需要手动触发首次同步。Workflow schedule 使用 `wrangler.jsonc` 中的 `*/30 * * * *`，时间为 UTC。

如果首次同步失败，Worker 会返回 `503`，不会伪装成空博客；请查看 Cloudflare Worker Logs，重点检查 `NOTION_TOKEN`、`NOTION_DATABASE_ID`、Notion Database 分享权限和字段配置。同步失败后会在 60 秒后自动重试。

仍然可以使用受保护的 `/__sync` 接口手动启动一次完整同步：

```bash
curl -X POST https://bmqy.net/__sync -H "Authorization: Bearer YOUR_SYNC_SECRET"
```

接口会返回 Workflow `instanceId`。查询同步状态：

```bash
curl "https://bmqy.net/__sync?instanceId=WORKFLOW_INSTANCE_ID" -H "Authorization: Bearer YOUR_SYNC_SECRET"
```

`/__sync` 的 GET/POST 请求都需要带正确的 Bearer Secret。

## 架构

```text
Cloudflare Workflow schedule（每 30 分钟）
  ↓
NotionContentSyncWorkflow
  ↓
每批 10 篇 + 10 秒间隔 + 自动重试
  ↓
src/lib/notion/notion-sync.ts
  ↓
R2: notion/content.json 和 notion/sync-state.json
  ↓
Astro SSR 页面与 API
  ↓
首页 / 文章页 / 分类 / 标签 / 归档 / RSS / Sitemap
```
