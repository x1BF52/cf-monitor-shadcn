# Not Nezha

> 长得像哪吒，但真的不是哪吒。  
> A minimal, calm React theme for [CF-Server-Monitor](https://github.com/huilang-me/CF-Server-Monitor).

**Not Nezha** 是面向 [CF-Server-Monitor](https://github.com/huilang-me/CF-Server-Monitor)（Cloudflare Workers + D1）的极简主题。采用 CFSM 原生协议与数据同步架构，结合类似 Nezha Dash v2 的克制视觉语言：打开就能看懂、异常足够醒目、正常状态足够安静。

## 核心特点

- **极简默认横条视图（Compact）**：双栏横向紧凑卡片，离线节点自动沉底并压缩为单行离线时长条，同时保留完整卡片、环形仪表与可排序表格共四种视图自由切换。
- **冷静的三网状态可视化**：默认 6px 无框状态条（支持切换为 Sparkline 折线）；高延迟可达节点保持柔和冷色，把琥珀/红色留给真实丢包与超时；节点禁用某条线路时自动隐藏。
- **详而不乱的详情页**：顶部实时资源卡 + `系统与硬件` / `运行与网络` 双栏键值卡片（不折叠、不截断）+ Recharts 历史曲线（峰值保留降采样、二进制网速刻度）+ 断线分析 + 计费与月度流量。
- **严谨的财务与流量口径**：支持多币种汇率换算（CNY 基准）、自然日到期倒计时；无到期日按量计费节点剩余价值为 `0` 且不误标“永久”（仅 `>100` 年买断显示“永久”）。
- **轻量实时同步**：WebSocket 乱序/空样本防护、后台标签页自动断开、前台恢复防快照回滚，遵循 CFSM 省 D1 配额策略。

## 安装使用

在 CF-Server-Monitor 后台 **系统设置 → 主题** 中填入构建分支地址即可：

```text
https://github.com/x1BF52/cf-monitor-shadcn/tree/build
```

每次推送至 `master` 分支后，GitHub Actions 会自动编译并将静态产物发布到 `build` 分支。

### 跨域 / 静态部署

如需独立部署到 Cloudflare Pages 或静态站点，取消 `index.html` 中 `<meta name="apiBase">` 的注释并填入 Worker 地址（支持逗号分隔多地址故障切换）：

```html
<meta name="apiBase" content="https://status.example.com" />
```

## 本地开发

```bash
npm install
npm run dev      # 开发服务器
npm test         # 运行内置 node --test 单测
npm run lint     # oxlint 静态检查
npm run build    # TypeScript 类型检查 + Vite 生产构建
```

## 技术栈与致谢

- React 19 + TypeScript + Vite + Tailwind CSS v4 + [shadcn/ui](https://ui.shadcn.com/) + [Recharts](https://recharts.org/)
- Originally forked from [LanHuangJG/cf-server-monitor-theme-shadcn](https://github.com/LanHuangJG/cf-server-monitor-theme-shadcn) (MIT License)
- 视觉信息架构致敬 [Nezha Dash v2](https://github.com/hamster1963/nezha-dash-v2)
- 后端协议适配 [CF-Server-Monitor](https://github.com/huilang-me/CF-Server-Monitor)

## License

MIT — 保留原作者版权声明，详见 [LICENSE](./LICENSE)。
