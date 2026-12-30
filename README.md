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

需要把 Notion Database 分享给你的 Notion Integration，否则 API 无法读取。当前部署环境是静态资源 Worker，`NOTION_TOKEN`、`NOTION_DATABASE_ID`、`SYNC_SECRET` 和 `NOTION_TIMEOUT_MS` 应配置在 Cloudflare 的构建时环境变量中；Worker 会在构建时把这些服务端配置注入同步代码，不会输出到浏览器静态资源。页面配置项也可以放在构建时环境变量中。`SITE_LOGO` 控制页头和作者头像使用的 Logo，支持站内路径或完整图片 URL，留空则使用站点默认 Logo；`SITE_FAVICON` 控制浏览器标签页图标，默认为 `/favicon.ico`；`SITE_AUTHOR` 和 `SITE_AUTHOR_BIO` 控制首页侧边栏和关于页作者信息；`SITE_THEME` 控制站点主题配色，可选 `mint` 或 `blue`；`SITE_SINCE` 控制页脚版权起始年份和运行天数，`SITE_ICP` 控制页脚 ICP 备案号展示，留空则不展示；`POSTS_PER_PAGE` 控制首页、分类页和标签页每页显示的文章数量；`NOTICE_CATEGORY` 控制首页提示条随机展示哪个分类中的文章纯文本内容；`CONTACT_QQ`、`CONTACT_EMAIL`、`CONTACT_GITHUB`、`CONTACT_TELEGRAM` 控制右下角悬浮联系按钮，留空则不展示对应按钮。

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

## 更新 README 文章目录

文章目录位于本文档末尾的 `START_SECTION:bmqy` 标记区块。Astro 构建完成后，可以运行以下命令从本地构建产物更新目录：

```bash
npm run update:readme
```

脚本默认读取 `dist/api/search.json`；没有本地构建产物时，会请求 `${SITE_URL}/api/search.json`。也可以通过 `README_API_URL` 指定文章 API 地址。当前 README 目录需要手动运行脚本更新。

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

<!--START_SECTION:bmqy-->

## 博客目录(2026-09-19 02:44:36更新)

[DBeaver WebDAV 备份插件](https://bmqy.net/2915.html)

[🎙️ 科技热文播报 - 2026-03-14](https://bmqy.net/2710.html)

[【vscode扩展】apis-tester](https://bmqy.net/2677.html)

[Notion工具人bot](https://bmqy.net/2676.html)

[VPS橱窗 - 一个简单的哪吒面板主题](https://bmqy.net/2675.html)

[ios17.0可以安装Trollstore了](https://bmqy.net/2674.html)

[windows服务器安装mysql踩坑指北](https://bmqy.net/2672.html)

[为哪吒面板增加视频背景](https://bmqy.net/2671.html)

[继续折腾astro](https://bmqy.net/2670.html)

[serv00部署FreshRSS](https://bmqy.net/2667.html)

[【原创】油猴脚本：哪吒VPS橱窗后台脚本](https://bmqy.net/2666.html)

[哪吒面板终极进化之VPS橱窗](https://bmqy.net/2665.html)

[哪吒面板default主题小鸡底部增加购买同款按钮](https://bmqy.net/2664.html)

[Typecho二开魔改简单指北](https://bmqy.net/2663.html)

[【原创】油猴脚本：论坛快捷回帖](https://bmqy.net/2662.html)

[简单米表：Typecho-Simple-Mibiao](https://bmqy.net/2661.html)

[Windows 11 23H2更新遇到下载错误解决方法](https://bmqy.net/2660.html)

[Microsoft 365 E5开发者订阅管理员双重认证丢失解决方法](https://bmqy.net/2659.html)

[Virtualbox安装Ubuntu不完全指北](https://bmqy.net/2658.html)

[一剑开天门](https://bmqy.net/2657.html)

[将chrome谷歌浏览器轻松打造成rss阅读器](https://bmqy.net/2656.html)

[地震云](https://bmqy.net/2655.html)

[罗刹海市](https://bmqy.net/2654.html)

[关于笑果我觉得还是罗翔老师说的好](https://bmqy.net/2653.html)

[推荐正在玩的游戏：SimpleMMO，附游戏助手SMMOHelper](https://bmqy.net/2652.html)

[集成Elog使用notion数据库](https://bmqy.net/2651.html)

[测试AI](https://bmqy.net/2650.html)

[再次折腾hexo](https://bmqy.net/2649.html)

[docker部署freshrss](https://bmqy.net/2648.html)

[apifox自动导入apidoc接口数据](https://bmqy.net/2645.html)

[vite项目使用tinymce插件axupimgs实现多图片上传](https://bmqy.net/2642.html)

[node项目部署到ftp](https://bmqy.net/2640.html)

[tomcat服务器上utf8编码的文件乱码解决方法](https://bmqy.net/2639.html)

[快捷指令：图床](https://bmqy.net/2637.html)

[七牛上传视频获取视频封面和缩略图](https://bmqy.net/2444.html)

[注销网站得慎重](https://bmqy.net/2364.html)

[【原创】ios捷径：捷径库](https://bmqy.net/2342.html)

[【原创】ios捷径：法定工作日打卡提醒](https://bmqy.net/2318.html)

[【原创】ios捷径：自动壁纸](https://bmqy.net/2312.html)

[【原创】ios捷径：倒班闹钟](https://bmqy.net/2287.html)

[idea找回执行git pull操作后，被覆盖的本地未提交的代码](https://bmqy.net/2274.html)

[altserver跳坑指北](https://bmqy.net/2254.html)

[吐一吐三丰云免费服务器](https://bmqy.net/2246.html)

[Microsoft Store中的应用软件如何备份数据](https://bmqy.net/2237.html)

[卖盘](https://bmqy.net/2194.html)

[利用frp实现微软远程桌面管理内网电脑之不完全指北](https://bmqy.net/2174.html)

[apicloud用tortoisesvn管理代码，实现按不同分支编译打包app](https://bmqy.net/2144.html)

[vscode插件提示：command 'extension.updateSettings' not found解决方法](https://bmqy.net/2139.html)

[apicloud使用alipayplus支付宝支付模块注意事项](https://bmqy.net/2130.html)

[【原创】越狱插件安装注意事项](https://bmqy.net/2088.html)

[api.closeFrameGroup的一些注意事项](https://bmqy.net/2081.html)

[【原创】ios捷径：我的心愿单](https://bmqy.net/1992.html)

[【原创】ios捷径：一键获取urlscheme](https://bmqy.net/1933.html)

[【原创】ios捷径：一键签到](https://bmqy.net/1874.html)

[【原创】ios捷径：qq群一键签到](https://bmqy.net/1844.html)

[【原创】ios捷径：百度搜索风云榜2.1.0](https://bmqy.net/1831.html)

[【原创】ios捷径：一键天气预报](https://bmqy.net/1816.html)

[【原创】ios捷径：微博热搜榜2.0强势更新](https://bmqy.net/1798.html)

[ios捷径：bmqy捷径库](https://bmqy.net/1777.html)

[自定义IntelliJ IDEA配置和插件的存放目录，以方便同步idea配置](https://bmqy.net/1773.html)

[wordpress平台next主题](https://bmqy.net/1754.html)

[vscode本地调试asp](https://bmqy.net/1711.html)

[ajaxFileUpload上传成功也执行error方法](https://bmqy.net/1707.html)

[更换回wordpress。。。](https://bmqy.net/1703.html)

[原地](https://bmqy.net/1568.html)

[2014.6.7拍摄](https://bmqy.net/1567.html)

[第一个浏览器扩展“取消关注主持人”发布成功](https://bmqy.net/1566.html)

[北门清燕](https://bmqy.net/1565.html)

[流浪哥](https://bmqy.net/1564.html)

[什么是偶像，因为他像偶。](https://bmqy.net/1563.html)

[blue memories quietly yesterday](https://bmqy.net/1562.html)

[新版百度首页设置“新窗口打开搜索页”](https://bmqy.net/1561.html)

[“Brackets-宋体”扩展](https://bmqy.net/1560.html)

[安卓手机低电量时自动关机](https://bmqy.net/1559.html)

[php-5.5.14+Apache-2.4.9+xDebug安装配置](https://bmqy.net/1558.html)

[再平和自然地表现,也掩盖不了内心地焦急](https://bmqy.net/1557.html)

[面对着巴西被7：1，我只想大笑三声“哇哈哈哈！让你们再赌球！”](https://bmqy.net/1556.html)

[燕美清照之天上的海](https://bmqy.net/1555.html)

[又一波儿天空来袭](https://bmqy.net/1553.html)

[为了有所为而有所拍](https://bmqy.net/1552.html)

[早早地一轮红日](https://bmqy.net/1551.html)

[就止一张](https://bmqy.net/1550.html)

[仰望天空](https://bmqy.net/1549.html)

[雷鸣雨早](https://bmqy.net/1548.html)

[早晨的雨，起早的景儿](https://bmqy.net/1547.html)

[八月第一张](https://bmqy.net/1546.html)

[八月第二波蓝天白云来袭](https://bmqy.net/1545.html)

[白云依旧](https://bmqy.net/1544.html)

[吐一吐360的开机优化](https://bmqy.net/1543.html)

[这算一景儿三拍么](https://bmqy.net/1542.html)

[扬帆起航](https://bmqy.net/1541.html)

[差一点儿就拍中了闪电](https://bmqy.net/1540.html)

[蓝蓝的天上白云飘](https://bmqy.net/1539.html)

[人闯红灯不可怕，车闯红灯也不可怕](https://bmqy.net/1538.html)

[感觉不错的水天一色](https://bmqy.net/1536.html)

[来四张凑数](https://bmqy.net/1535.html)

[治世之能臣，乱世之废柴](https://bmqy.net/1534.html)

[miui开启节省流量功能后数据流量不能使用的问题](https://bmqy.net/1533.html)

[其实我不是强迫症](https://bmqy.net/1532.html)

[到哪都有wifi的人](https://bmqy.net/1531.html)

[myeclipse新拷贝到电脑后错误弹窗，无法打开的解决方法](https://bmqy.net/1530.html)

[“上盈其志，下务其功。悠悠黄河，吾其济乎！”](https://bmqy.net/1529.html)

[心无所倚](https://bmqy.net/1528.html)

[dedecms列表页调用文章内容](https://bmqy.net/1527.html)

[dedecms更换html编辑器为ueditor](https://bmqy.net/1526.html)

[dedecms清空所有文章且以后新建文章id从1开始](https://bmqy.net/1525.html)

[ueditor编辑器创建超链接时添加class样式](https://bmqy.net/1524.html)

[万网空间服务器上传网站后出现HTTP500.19错误](https://bmqy.net/1523.html)

[js获取鼠标当前所在页面位置](https://bmqy.net/1522.html)

[Active Server Pages 错误 ‘ASP 0107’解决办法](https://bmqy.net/1521.html)

[如今这年头，宅在家里、不凑热闹也是一种自保地方式。](https://bmqy.net/1520.html)

[dedecms调用指定单一子栏目文章列表无内容的问题](https://bmqy.net/1519.html)

[AspCms在子菜单栏目后面显示产品数量或新闻数量的解决办法](https://bmqy.net/1518.html)

[dedecms增加新留言邮件提醒和后台留言管理模块](https://bmqy.net/1517.html)

[dedecms重新安装后，文件中链接地址多出“include”路径的解决方法](https://bmqy.net/1516.html)

[做梦也似大电影](https://bmqy.net/1515.html)

[wordpress使用twentyfifteen模板做子主题所遇问题的解决及记录](https://bmqy.net/1514.html)

[诺不轻信人不负我，言不轻诺我不负人](https://bmqy.net/1513.html)

[京城2015年的第一场雪](https://bmqy.net/1512.html)

[2015上天班第一天](https://bmqy.net/1511.html)

[为了解决小米手机内部存储空间不足问题，对手机进行重新分区](https://bmqy.net/1510.html)

[图片放入到indesign中后变亮、颜色都变浅的解决办法](https://bmqy.net/1509.html)

[windows不能在本地计算机启动apache服务的解决方法](https://bmqy.net/1508.html)

[使用“Standalone Sitemap Generator”工具生成sitemap.xml和sitemap.html网站地图](https://bmqy.net/1507.html)

[dedecms面包屑导航链接样式修改](https://bmqy.net/1506.html)

[wordpress重新安装出现“wordpress database error，can’t find file”错误](https://bmqy.net/1505.html)

[小米2、2S合并分区](https://bmqy.net/1504.html)

[百度谷歌一键切换（bmqy修复版）](https://bmqy.net/1503.html)

[生活就是做一点坏事，之后就再多做好事](https://bmqy.net/1502.html)

[dedecms使用ajax调用指定栏目文章列表](https://bmqy.net/1501.html)

[仿站作品1](https://bmqy.net/1500.html)

[仿站制作2](https://bmqy.net/1499.html)

[仿站制作3](https://bmqy.net/1498.html)

[仿站制作4](https://bmqy.net/1497.html)

[wordpress在指定分类下的文章内容后显示自定义推广信息](https://bmqy.net/1496.html)

[解决wordpress添加主题时列表中缩略图不显示的问题](https://bmqy.net/1495.html)

[ie8使背景图片全屏显示的方法及问题](https://bmqy.net/1494.html)

[一个坏人好事做的再多，也抵不上一件坏事毁的彻底](https://bmqy.net/1493.html)

[设为首页、添加收藏的javascript代码](https://bmqy.net/1492.html)

[瞎子和近视的区别](https://bmqy.net/1491.html)

[简单的jquery滑动门代码](https://bmqy.net/1490.html)

[百度siteApp创建移动站后，提示“开发者模式出错”的解决方法](https://bmqy.net/1489.html)

[数钱数到不愿醒，睡觉睡到腿抽筋儿](https://bmqy.net/1488.html)

[webstorm10配置less编译环境](https://bmqy.net/1487.html)

[再咏咳](https://bmqy.net/1486.html)

[做梦想](https://bmqy.net/1485.html)

[VMware-workstation 12 安装 Mac OS X 10.10](https://bmqy.net/1484.html)

[读老树画画随感](https://bmqy.net/1483.html)

[仿站制作5](https://bmqy.net/1482.html)

[ueditor百度编辑器添加自定义模板并设为默认](https://bmqy.net/1481.html)

[wordpress头像不显示解决方法](https://bmqy.net/1480.html)

[用子主题functions.php添加自定义功能后访问网站报错解决方法](https://bmqy.net/1479.html)

[Android手机下输入框获取焦点时, 输入法挡住输入框bug的解决方法](https://bmqy.net/1478.html)

[吐一吐中信的升白金](https://bmqy.net/1477.html)

[sublime自动编译less2css插件，保存时提示系统找不到指定文件](https://bmqy.net/1476.html)

[idea编译less并使用autoprefixer](https://bmqy.net/1475.html)

[使用chrome浏览器调试移动端web页面](https://bmqy.net/1474.html)

[idea配置less自动编译](https://bmqy.net/1473.html)

[wordpress添加twentysixteen子主题](https://bmqy.net/1472.html)

[吐槽腾讯大王卡](https://bmqy.net/1471.html)

[吐槽百度翻译之离线翻译包](https://bmqy.net/1469.html)

[Google play下载app状态栏进度显示异常的应对方法](https://bmqy.net/1468.html)

[清燕的云集小店](https://bmqy.net/1467.html)

[自制chrome扩展：百度云分享链接一键登录](https://bmqy.net/1466.html)

[为子主题增加主题选项功能](https://bmqy.net/1465.html)

[asp解析json的方法](https://bmqy.net/1464.html)

[华为mate8（b584）root过程简要记录](https://bmqy.net/1463.html)

[wordpress新添加页面显示评论](https://bmqy.net/1462.html)

[仿站制作6](https://bmqy.net/1461.html)

[聚名网辅助工具](https://bmqy.net/1460.html)

[淘米辅助工具](https://bmqy.net/1459.html)

[echarts中tooltips自定义数据结构与样式](https://bmqy.net/1458.html)

[生命不息，折腾不止之“hexo”](https://bmqy.net/1457.html)

[h5移动端ios输入法软键盘导致fixed布局bug的解决方案](https://bmqy.net/1456.html)

[js实现中文转换成拼音](https://bmqy.net/1455.html)

[js格式化时间显示](https://bmqy.net/1454.html)

[“idea已连接上ftp但看不到文件”的解决办法](https://bmqy.net/1453.html)

[微信小程序“支付签名验证失败”问题的解决参考](https://bmqy.net/1452.html)

[vscode软件窗口标题栏显示文件完整路径](https://bmqy.net/1451.html)

[一键收取熊猫守护者威力值](https://bmqy.net/1450.html)

<!--END_SECTION:bmqy-->
