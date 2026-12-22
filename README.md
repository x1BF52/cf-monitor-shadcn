<div align="center">

# Not Nezha

**长得像哪吒，但真的不是哪吒。**  
一款克制、冷静、打开就能看懂的 [CF-Server-Monitor](https://github.com/huilang-me/CF-Server-Monitor) 第三方主题。

![CF-Server-Monitor](https://img.shields.io/badge/CF--Server--Monitor-2.8.8%2B-0ea5e9?style=flat-square)
![React](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-v4-38bdf8?style=flat-square&logo=tailwindcss&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-38%20passed-22c55e?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-64748b?style=flat-square)

<br />
<br />

<img src="./docs/preview.png" alt="Not Nezha 首页预览（浅色模式）" width="100%" />

<details>
<summary>查看更多截图（深色模式 · 节点详情页）</summary>

<br />

<img src="./docs/preview-dark.png" alt="Not Nezha 首页预览（深色模式）" width="100%" />

<br />

<img src="./docs/preview-detail.png" alt="Not Nezha 节点详情页预览" width="100%" />

</details>

</div>

---

## 这是什么？

**Not Nezha** 是专门为 **CF-Server-Monitor（Cloudflare Workers + D1）** 打造的极简监控主题：

- **外观上**：借鉴了 [Nezha Dash v2](https://github.com/hamster1963/nezha-dash-v2) 的清爽排版——无框页头、4 格概览、双栏极简横条，一眼扫完所有机器状态；
- **内核上**：100% 原生适配 CF-Server-Monitor 协议（Workers WebSocket、D1 省配额策略、三网与扩展探测、多币种剩余价值、私有站访问门禁），和哪吒后端毫无关系。

一句话总结我们的设计原则：**正常状态足够安静，异常信号足够醒目，详情信息足够完整。**

---

## 30 秒极速上手

打开 CF-Server-Monitor 管理后台 → **系统设置 → 主题**，直接填入下面的地址保存即可：

```text
https://github.com/x1BF52/cfsm-theme-not-nezha/tree/build
```

> 💡 **为什么是 `/tree/build`？**  
> 每次代码更新到 `master`，GitHub Actions 会自动打包编译并推送到 `build` 分支，你的探针无需自己折腾构建环境即可保持最新。如果遇到 CDN 缓存未及时刷新，也可以把末尾的 `build` 换成该分支最新的 7 位 commit ID。

---

## 有哪些贴心细节？

### 1. 四种视图，按习惯自由切换

| 视图 | 适合场景 | 亮点 |
|---|---|---|
| **极简横条** *(默认)* | 日常盯盘 / 手机端 | 桌面双栏、手机单栏，离线节点自动沉底为单行并标注离线时长 |
| **详细卡片** | 看近期延迟走势 | 带 6px 无框三网状态条或 Sparkline 折线、悬停查看每格精确时间与丢包 |
| **环形仪表** | 直观扫资源负载 | 响应式环形百分比仪表 + 统一 75% / 90% 告警阈值 |
| **数据表格** | 机器多、横向对比 | 点击表头三态排序（降序 → 升序 → 默认），流量列自动拆分“配额占比”与“无限流量”不混排 |

> ✨ 首页默认按需加载，极简横条首屏不下载其他视图与图表库代码（首页主包仅 `~131 KB` gzip，详情页主体仅 `~12 KB` gzip）。

### 2. 冷静不焦虑的网络可视化（支持最多 8 路探测）

- **高延迟不爆红**：海外机器 300ms 只要 `0%` 丢包，依然保持柔和冷静色调；**只有真实丢包或超时**才会出现琥珀色 / 红色提示。
- **丢包在前，延迟对齐**：丢包百分比放在延迟左侧（如 `16% 334ms`），所有 `ms` 严丝合缝竖直右对齐，手机端一眼扫出异常。
- **原生适配 8 路探测**：除内置 `电信 / 联通 / 移动 / BGP` 外，完整支持 CFSM 2.8.8 的 `Node 1–4` 扩展探测；未启用的线路自动隐藏不占空间，极简横条超 4 路时优先保留异常线路并以 `+N` 提示。

### 3. 详情页“详而不乱”

点开任意节点，信息从上到下清清楚楚，**硬件规格绝不折叠、绝不省略截断**：

1. **顶部身份栏**：国旗、节点名、在线状态、分组、运行时长与最后更新时间；
2. **实时资源卡**：CPU、内存、磁盘、Swap 进度条一目了然；
3. **双栏键值卡片**：左侧 `系统与硬件`（CPU 型号、GPU 自动解析 JSON 数组、OS、内核、双栈 IP、探针版本），右侧 `运行与网络`（实时网速、累计流量、负载、TCP/UDP 连接、进程数、磁盘 I/O 与全部线路延迟）；
4. **历史曲线与断线记录**：Recharts 懒加载交互图表，支持 `10分 / 30分 / 1时 / 6时 / 24时 / 7天`，**24 小时内短窗口随 WebSocket 实时滚动**；图表断点与断线分析共用同一阈值，结论完全一致；
5. **计费与月度流量**：价格、自然日到期倒计时、自动续费与月流量进度条。

### 4. 靠谱的账本、实时同步与访问安全

- **不虚构剩余价值**：支持 40+ 币种自动汇率换算（按日缓存 CNY 基准）；无到期日的按量计费节点剩余价值为 `0` 且不显示“永久”，只有 `>100` 年买断才会标为“永久”。
- **丝滑省配额的实时同步**：首页与详情共用 1 秒 WebSocket 批处理节流、指数退避重连与超时暂停；自动合并 `/api/servers` 附带的 `latestReportUpdates`；后台切出自动断开、切回前台不回滚最新指标、空样本绝不把离线机器刷回在线。
- **支持私有站点与隐藏策略**：自动携带 `jwt_token` 与 Turnstile 请求头；开启私有访问或遇到 `401` 时展示极简登录引导页，不盲发受限请求；直达详情页时同样严格遵守后台 `sysConfig` 隐藏开关。

### 5. 顺手的小交互

- 🖱️ **点概览直接筛选**：首页顶部「服务器总数 / 在线 / 离线」三格本身就是筛选按钮。
- ⌨️ **键盘快捷搜索**：按 `/` 瞬间聚焦搜索框，按 `Esc` 一键清空关键词。
- 🎨 **外观可调**：右上角直接切换亮/暗/跟随系统、三种卡片材质（`纯色 / 柔和 / 毛玻璃`）、以及状态条 / 折线样式，无需进二级菜单。

---

## 进阶配置（可选）

### 后台 `theme_options` 配置项

在 CF-Server-Monitor 后台的主题配置 JSON 中可按需填入以下字段（均为可选，作为站点默认值；访客手动切换偏好后会优先记住本地选择）：

| 字段 | 说明 | 示例值 |
|---|---|---|
| `announcement` | 首页顶部公告栏（支持关闭） | `"维护通知：本周日凌晨升级内核"` |
| `footer` | 页脚左侧自定义文案 | `"0x1BF52 的自用探针"` |
| `github` | 顶栏 GitHub 图标跳转链接 | `"https://github.com/your-name"` |
| `afdian` | 顶栏爱心图标（爱发电/赞助链接，不填则隐藏） | `"https://afdian.com/a/your-name"` |
| `surface` | 默认卡片材质 | `"solid"` / `"soft"` / `"glass"` |
| `pingStyle` | 完整卡片默认探测样式 | `"strip"`（状态条） / `"sparkline"`（折线） |
| `accent` | 默认强调色 | `"default"` / `"blue"` / `"violet"` / `"emerald"` / `"rose"` / `"amber"` / `"orange"` / `"teal"` |

### 配套 `/admin` 管理后台样式（可选）

CF-Server-Monitor 的 `/admin` 使用官方内置管理页面，不会随前台主题切换。如需让登录页和管理工作区也采用 **Not Nezha** 的极简中性风格（去 CRT 扫描线、无框顶栏与页脚、4 格概览卡、表单及弹窗统一外观，并跟随后台自身的浅色 / 深色 / 系统主题设置，零修改官方后端），可以直接使用仓库内置的纯 CSS 片段：

1. 打开 [`docs/admin-theme.html`](./docs/admin-theme.html)，点击右上角 **Copy raw file** 复制完整内容（保留 `<style>` 标签）；
2. 进入管理后台 → **设置 → 外观 2 → 自定义 `<head>`**；
3. 保留已有内容，将样式追加到末尾，保存后刷新 `/admin` 即可生效。

> 💡 **兼容性与作用范围**  
> - 全部规则基于现代浏览器的 CSS `:has()` 限定在 `#admin-content` 与 `#login-overlay` 作用域内（含 `html` / `body` 画布层），不会在 Not Nezha 或官方内置前台触发视觉样式（但因 `custom_head` 为全站 HTML 注入项，公开页仍会随 HTML 下发该片段）。  
> - 官方默认 CSP 允许内联样式，无需额外配置静态资源白名单；多站点部署请在对应站点同源后台中修改外观设置。  
> - 如需还原，仅删除 `<style id="not-nezha-admin">` 至对应 `</style>` 的完整片段并保存刷新即可，勿清空其他自定义内容。

### 独立部署（Cloudflare Pages / 静态托管）

如果你希望前后端分离托管，只需两步：

1. 打开 [`index.html`](./index.html)，取消 `<meta name="apiBase">` 的注释并填入你的 Worker 地址（支持英文逗号分隔多个备用源自动故障切换）：
   ```html
   <meta name="apiBase" content="https://status.example.com" />
   ```
2. 执行 `npm run build`，将生成的 `dist/` 目录部署到 Cloudflare Pages 或任意静态托管平台即可。

---

## 本地开发与测试

需要 Node.js 22+（内置 `node --test` 运行单元测试，零额外测试框架依赖）：

```bash
npm install      # 安装依赖
npm run dev      # 启动本地开发服务器
npm test         # 运行 38 项核心模块单元测试
npm run lint     # 运行 oxlint 静态检查
npm run build    # TypeScript 类型检查 + Vite 生产构建
```

---

## 技术栈与开源致谢

- **技术栈**：React 19 · TypeScript · Vite · Tailwind CSS v4 · [shadcn/ui](https://ui.shadcn.com/) · [Recharts](https://recharts.org/) · Lucide Icons
- **项目起源**：Originally forked from [LanHuangJG/cf-server-monitor-theme-shadcn](https://github.com/LanHuangJG/cf-server-monitor-theme-shadcn)（MIT License），在此基础上完成了数据内核重构、极简视觉改版与 CFSM 2.8.8 协议适配
- **视觉灵感**：[Nezha Dash v2](https://github.com/hamster1963/nezha-dash-v2)
- **后端生态**：[CF-Server-Monitor](https://github.com/huilang-me/CF-Server-Monitor)

## License

[MIT](./LICENSE) — 完整保留原作者版权声明。
