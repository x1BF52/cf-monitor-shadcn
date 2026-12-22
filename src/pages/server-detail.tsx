import {
  Activity,
  ArrowLeft,
  BadgeDollarSign,
  CheckCircle2,
  Cpu,
  Gauge,
  RefreshCw,
} from 'lucide-react'
import * as React from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import { AccessGate } from '@/components/access-gate'
import { DetailSkeleton } from '@/components/detail-skeleton'
import { Footer } from '@/components/footer'
import { HistoryChartLazy } from '@/components/history-chart-lazy'
import { OsIcon } from '@/components/os-icon'
import { ServerGroupTag } from '@/components/server-group-tag'
import { HeaderActions } from '@/components/site-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useApp } from '@/hooks/use-app'
import { useNow } from '@/hooks/use-now'
import { useServerDetail } from '@/hooks/use-server-detail'
import { assetUrl } from '@/lib/api'
import { formatCNY, remainingValueCNY } from '@/lib/finance'
import {
  formatBytes,
  formatExpiry,
  formatGpuInfo,
  formatLossPercent,
  formatMB,
  formatPrice,
  formatSpeed,
  formatTrafficPercent,
  formatUptime,
  getUsageBarClass,
  isFlagEnabled,
  isOnline,
  parseServerTags,
  timeAgo,
  trafficLimitBytes,
  trafficPercentRaw,
  trafficUsedBytes,
  usedPercent,
} from '@/lib/format'
import { resolveHistoryAnalysisEnd } from '@/lib/monitor-recovery'
import { analyzeOutages, formatDuration } from '@/lib/outages'
import { buildLiveCarriers, lossLevel } from '@/lib/three-net'
import { cn } from '@/lib/utils'

function flagUrl(region?: string): string | null {
  if (!region) return null
  const code = region.trim().toLowerCase()
  if (!/^[a-z]{2}$/.test(code)) return null
  return assetUrl(`/flags/${code}.svg`)
}

function HeaderFlag({ region }: { region?: string }) {
  const url = flagUrl(region)
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null)
  if (!url || failedUrl === url) return null
  return (
    <img
      src={url}
      alt={region}
      className="h-4 w-6 shrink-0 rounded-[2px] object-cover ring-1 ring-border/40"
      onError={() => setFailedUrl(url)}
    />
  )
}

function CompactMetric({
  label,
  value,
  sub,
  percent,
}: {
  label: string
  value: string
  sub?: string
  percent: number
}) {
  const safe = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0))
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-sm font-semibold tabular-nums">{value}</span>
      </div>
      <Progress
        value={safe}
        aria-label={`${label} ${value}`}
        indicatorClassName={getUsageBarClass(percent)}
        className="h-[3px]"
      />
      {sub ? (
        <div className="text-[11px] leading-snug break-words text-muted-foreground tabular-nums">
          {sub}
        </div>
      ) : null}
    </div>
  )
}

// 整齐的键值详情行：左固定标签、右自然换行显示完整信息，绝不裁切
function DetailRow({
  label,
  value,
  icon,
  valueClassName,
}: {
  label: string
  value: React.ReactNode
  icon?: React.ReactNode
  valueClassName?: string
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-xs">
      <span className="w-20 shrink-0 text-muted-foreground">{label}</span>
      <span
        className={cn(
          'flex min-w-0 flex-1 items-center justify-end gap-1.5 text-right font-medium break-words text-foreground tabular-nums',
          valueClassName
        )}
      >
        {icon}
        <span className="min-w-0 break-words [overflow-wrap:anywhere]">
          {value}
        </span>
      </span>
    </div>
  )
}

export function ServerDetail() {
  const { id } = useParams<{ id: string }>()
  if (!id) return null
  return <ServerDetailContent key={id} id={id} />
}

function ServerDetailContent({ id }: { id: string }) {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    config,
    retryConfig,
    accessState,
    markAuthRequired,
    markVerificationRequired,
    ensureSysConfig,
    visibility,
    netNames,
    rates,
  } = useApp()
  const now = useNow(15_000)

  // 直接访问/刷新详情页时确保全局展示策略（sysConfig）已拉取，避免绕过后台隐藏项
  React.useEffect(() => {
    if (accessState === 'ready') {
      ensureSysConfig()
    }
  }, [accessState, ensureSysConfig])

  const {
    server,
    serverLoading,
    serverError,
    history,
    historyLoading,
    historyError,
    historyFetchedAt,
    hours,
    setHours,
    connection,
    frozenAt,
    reconnect,
    retryServer,
    retryHistory,
  } = useServerDetail(id, {
    initialHours: 1,
    wsTimeoutMinutes: config?.frontend_ws_timeout_minutes ?? 0,
    enabled: accessState === 'ready',
    onAuthError: markAuthRequired,
    onForbiddenError: markVerificationRequired,
    onResumeSync: ensureSysConfig,
  })

  const handleBack = React.useCallback(() => {
    const state = location.state as { fromDashboard?: boolean } | null
    if (state?.fromDashboard) {
      navigate(-1)
    } else {
      navigate('/')
    }
  }, [location.state, navigate])

  // 主动暂停或本地断连时冻结观察时钟（保留节点真实 last_updated），确保离线/在线状态不被本地网络波动误改
  const statusClock = frozenAt ?? now
  const online = server ? isOnline(server, statusClock) : false
  const expectedIntervalMs =
    server?.report_interval && server.report_interval > 0
      ? server.report_interval * 1000
      : undefined

  const outageAnalysis = React.useMemo(() => {
    if (historyLoading || historyError) {
      return { status: 'insufficient' as const, outages: [] }
    }
    const latestHistoryTs =
      history.length > 0 ? (history[history.length - 1]?.timestamp ?? 0) : 0
    // 短窗口纳入最新实时样本时间戳，避免 15 秒时钟粒度截断刚到达的 WS 历史点
    const liveEnd =
      connection === 'connected'
        ? Math.max(statusClock, latestHistoryTs)
        : statusClock
    // 长窗口（>24h）为静态 HTTP 快照，统计起点与末端均固定于快照时间
    const anchorNow = resolveHistoryAnalysisEnd(
      hours,
      historyFetchedAt,
      liveEnd
    )
    const windowStart = anchorNow - hours * 3_600_000
    // 短窗口在浏览器自身失联期间限制统计末端为历史快照时间，避免把本地失联误判为节点持续断线
    const snapshotEnd =
      hours > 24
        ? anchorNow
        : (connection === 'disconnected' || connection === 'connecting') &&
            historyFetchedAt
          ? historyFetchedAt
          : undefined
    return analyzeOutages(history, windowStart, anchorNow, {
      isLiveOnline: online,
      snapshotEnd,
      expectedIntervalMs,
    })
  }, [
    history,
    historyLoading,
    historyError,
    historyFetchedAt,
    hours,
    statusClock,
    connection,
    online,
    expectedIntervalMs,
  ])

  const carriers = React.useMemo(() => {
    if (!server || !visibility.showThreeNet) return []
    return buildLiveCarriers(server, netNames)
  }, [server, visibility.showThreeNet, netNames])

  if (
    accessState === 'login-required' ||
    accessState === 'verification-required'
  ) {
    return (
      <div className="mx-auto w-full max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8">
        <header className="mb-4 flex items-center justify-between gap-2 py-1">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
            onClick={handleBack}
          >
            <ArrowLeft className="size-4" />
            <span>返回</span>
          </Button>
          <HeaderActions />
        </header>
        <AccessGate mode={accessState} onRetry={retryConfig} />
        <Footer
          version={config?.version}
          text={
            typeof config?.theme_options?.footer === 'string'
              ? config.theme_options.footer
              : ''
          }
        />
      </div>
    )
  }

  if (accessState === 'checking') {
    return <DetailSkeleton />
  }

  if (!server) {
    if (serverError) {
      return (
        <div className="mx-auto w-full max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8">
          <header className="mb-4 flex items-center justify-between gap-2 py-1">
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
              onClick={handleBack}
            >
              <ArrowLeft className="size-4" />
              <span>返回</span>
            </Button>
            <HeaderActions />
          </header>

          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive"
          >
            <span>节点信息加载失败：{serverError}</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleBack}>
                返回列表
              </Button>
              <Button size="sm" onClick={retryServer}>
                <RefreshCw className="size-3.5" />
                重试
              </Button>
            </div>
          </div>
          <Footer
            version={config?.version}
            text={
              typeof config?.theme_options?.footer === 'string'
                ? config.theme_options.footer
                : ''
            }
          />
        </div>
      )
    }
    if (serverLoading) return <DetailSkeleton />
    return null
  }

  const cpu =
    typeof server.cpu === 'number' && Number.isFinite(server.cpu)
      ? Math.min(100, Math.max(0, server.cpu))
      : 0
  const ramPercent = usedPercent(server.ram_used, server.ram_total)
  const diskPercent = usedPercent(server.disk_used, server.disk_total)
  const swapPercent = usedPercent(server.swap_used, server.swap_total)
  const usedBytes = trafficUsedBytes(server)
  const limitBytes = trafficLimitBytes(server.traffic_limit)
  const trafficPercent = trafficPercentRaw(usedBytes, limitBytes)
  const expiry = formatExpiry(server.expire_date, now)
  const billingCalcNow = Math.floor(now / 3_600_000) * 3_600_000
  const remainingValue = visibility.showValue
    ? remainingValueCNY(server, rates, billingCalcNow)
    : 0
  const tags = parseServerTags(server.tags)

  const priceText = visibility.showPrice
    ? formatPrice(server.price, server.currency, server.billing_cycle)
    : ''
  const hasPrice = Boolean(priceText && priceText !== '-')
  const hasExpire = Boolean(visibility.showExpire && server.expire_date?.trim())
  const hasBillingLeft =
    hasPrice || (visibility.showValue && remainingValue > 0) || hasExpire
  const hasBillingInfo = hasBillingLeft || visibility.showTraffic

  const hasDiskIo =
    server.disk != null &&
    (typeof server.disk.read_bps === 'number' ||
      typeof server.disk.write_bps === 'number')

  const hasV4 = isFlagEnabled(server.ip_v4)
  const hasV6 = isFlagEnabled(server.ip_v6)
  const ipProtocol =
    hasV4 && hasV6
      ? 'IPv4 / IPv6'
      : hasV4
        ? '仅 IPv4'
        : hasV6
          ? '仅 IPv6'
          : ''
  const gpuText = formatGpuInfo(server.gpu_info)

  // 离线节点运行时长冻结至最后上报时间，避免断线后仍持续增长造成在线错觉
  const uptimeClock =
    online ? statusClock : server.last_updated || statusClock

  const subtitleParts = [
    server.region || null,
    server.boot_time
      ? `${online ? '运行' : '离线前运行'} ${formatUptime(server.boot_time, uptimeClock)}`
      : null,
    `更新于 ${timeAgo(server.last_updated, now)}`,
  ].filter((part): part is string => Boolean(part))

  return (
    <div className="mx-auto w-full max-w-5xl px-3.5 py-3.5 sm:px-6 sm:py-6 lg:px-8">
      {/* ① 无框导航 + 独立全宽节点身份 */}
      <header className="mb-3 flex items-center justify-between gap-2 py-0.5 sm:mb-4">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
          onClick={handleBack}
        >
          <ArrowLeft className="size-4" />
          <span>返回</span>
        </Button>
        <HeaderActions />
      </header>

      <section className="mb-4 space-y-1 px-0.5 sm:mb-5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <HeaderFlag region={server.region} />
          <h1 className="text-lg font-semibold tracking-tight break-words sm:text-xl">
            {server.name}
          </h1>
          <Badge
            variant={online ? 'success' : 'destructive'}
            className="shrink-0"
          >
            {online && (
              <span
                className="size-1.5 rounded-full bg-[var(--status-online-dot)]"
                aria-hidden="true"
              />
            )}
            {online ? '在线' : '离线'}
          </Badge>
          <ServerGroupTag group={server.server_group} size="md" />
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
          {subtitleParts.map((part, idx) => (
            <React.Fragment key={`${part}-${idx}`}>
              {idx > 0 && <span aria-hidden="true">·</span>}
              <span>{part}</span>
            </React.Fragment>
          ))}
          {connection === 'paused' && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={reconnect}
                className="text-primary underline-offset-4 hover:underline"
              >
                实时已暂停，点击恢复
              </button>
            </>
          )}
          {connection === 'disconnected' && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={reconnect}
                className="text-destructive underline-offset-4 hover:underline"
              >
                已断开 · 快照已冻结
              </button>
            </>
          )}
          {connection === 'connecting' && (
            <>
              <span aria-hidden="true">·</span>
              <span role="status" className="text-muted-foreground">
                {frozenAt !== null ? '重新连接中' : '连接中'}
              </span>
            </>
          )}
        </div>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {tags.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-[11px]">
                {tag}
              </Badge>
            ))}
          </div>
        )}
      </section>

      <div className="space-y-4">
        {/* ② 实时资源与总容量卡 */}
        <Card className="gap-0 py-4 shadow-none">
          <CardContent className="px-4 sm:px-5">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 sm:grid-cols-4 sm:gap-x-6">
              <CompactMetric
                label="CPU"
                value={`${cpu.toFixed(1)}%`}
                sub={
                  server.cpu_cores
                    ? `${server.cpu_cores} 核`
                    : server.load_avg
                      ? `负载 ${server.load_avg.split(' ')[0]}`
                      : undefined
                }
                percent={cpu}
              />
              <CompactMetric
                label="内存"
                value={`${ramPercent.toFixed(0)}%`}
                sub={`${formatMB(server.ram_used)} / ${formatMB(server.ram_total)}`}
                percent={ramPercent}
              />
              <CompactMetric
                label="磁盘"
                value={`${diskPercent.toFixed(0)}%`}
                sub={`${formatMB(server.disk_used)} / ${formatMB(server.disk_total)}`}
                percent={diskPercent}
              />
              <CompactMetric
                label="Swap"
                value={server.swap_total ? `${swapPercent.toFixed(0)}%` : '—'}
                sub={
                  server.swap_total
                    ? `${formatMB(server.swap_used)} / ${formatMB(server.swap_total)}`
                    : '未启用'
                }
                percent={server.swap_total ? swapPercent : 0}
              />
            </div>
          </CardContent>
        </Card>

        {/* ③ 系统与硬件 + 运行与网络（置于图表上方，完整展开、工整双栏） */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="gap-0 py-4 shadow-none">
            <CardContent className="px-4 sm:px-5">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
                <Cpu className="size-4 text-muted-foreground" />
                <span>系统与硬件</span>
              </div>
              <div className="divide-y divide-border/50">
                {server.cpu_info && (
                  <DetailRow label="处理器" value={server.cpu_info} />
                )}
                {server.cpu_cores ? (
                  <DetailRow label="核心数" value={`${server.cpu_cores} 核`} />
                ) : null}
                {gpuText && <DetailRow label="显卡" value={gpuText} />}
                {server.os && (
                  <DetailRow
                    label="操作系统"
                    value={server.os}
                    icon={
                      <OsIcon os={server.os} className="size-3.5 shrink-0" />
                    }
                  />
                )}
                {server.arch && <DetailRow label="架构" value={server.arch} />}
                {server.kernel_version && (
                  <DetailRow label="内核" value={server.kernel_version} />
                )}
                {ipProtocol && <DetailRow label="网络栈" value={ipProtocol} />}
                {server.boot_time ? (
                  <DetailRow
                    label={online ? '运行时长' : '离线前运行'}
                    value={formatUptime(server.boot_time, uptimeClock)}
                  />
                ) : null}
                {server.agent_version && (
                  <DetailRow label="探针版本" value={server.agent_version} />
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="gap-0 py-4 shadow-none">
            <CardContent className="px-4 sm:px-5">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
                <Gauge className="size-4 text-muted-foreground" />
                <span>运行与网络</span>
              </div>
              <div className="divide-y divide-border/50">
                <DetailRow
                  label="实时网速"
                  value={
                    online ? (
                      <span className="inline-flex flex-wrap justify-end gap-x-2.5">
                        <span>↓ {formatSpeed(server.net_in_speed)}</span>
                        <span className="text-muted-foreground">
                          ↑ {formatSpeed(server.net_out_speed)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )
                  }
                />
                <DetailRow
                  label="累计流量"
                  value={
                    <span className="inline-flex flex-wrap justify-end gap-x-2.5">
                      <span>↓ {formatBytes(server.net_rx)}</span>
                      <span className="text-muted-foreground">
                        ↑ {formatBytes(server.net_tx)}
                      </span>
                    </span>
                  }
                />
                <DetailRow
                  label="负载 (1/5/15)"
                  value={server.load_avg || '-'}
                />
                <DetailRow
                  label="TCP / UDP"
                  value={`${server.tcp_conn ?? '-'} / ${server.udp_conn ?? '-'}`}
                />
                <DetailRow
                  label="进程数"
                  value={server.processes != null ? String(server.processes) : '-'}
                />
                {hasDiskIo && (
                  <DetailRow
                    label="磁盘 I/O"
                    value={`读 ${formatSpeed(server.disk?.read_bps)} · 写 ${formatSpeed(server.disk?.write_bps)}${typeof server.disk?.util === 'number' ? ` · 繁忙 ${server.disk.util.toFixed(0)}%` : ''}`}
                  />
                )}
              </div>

              {carriers.length > 0 && (
                <div
                  className={cn(
                    'mt-2.5 grid gap-x-4 gap-y-1.5 border-t border-border/60 pt-3 text-xs tabular-nums',
                    carriers.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  )}
                >
                  {carriers.map((c) => (
                    <div
                      key={c.key}
                      className="flex items-baseline justify-between gap-2"
                    >
                      <span className="truncate text-muted-foreground">
                        {c.label}
                      </span>
                      <span className="inline-flex shrink-0 items-baseline gap-1.5">
                        {c.loss !== null && c.loss > 0 && (
                          <span
                            className={cn(
                              'text-[11px] font-medium',
                              lossLevel(c.loss) === 'bad'
                                ? 'text-[var(--ping-bad-foreground)]'
                                : 'text-[var(--ping-warn-foreground)]'
                            )}
                          >
                            {formatLossPercent(c.loss)}
                          </span>
                        )}
                        <span
                          className={cn(
                            'font-medium',
                            c.ping.kind === 'timeout'
                              ? 'text-[var(--ping-bad-foreground)]'
                              : 'text-foreground'
                          )}
                        >
                          {c.ping.kind === 'timeout'
                            ? '超时'
                            : `${Math.round(c.ping.value ?? 0)}ms`}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ④ 历史指标与峰值 */}
        <Card className="shadow-none">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0 sm:px-5">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Activity className="size-4 text-muted-foreground" /> 历史指标
            </CardTitle>
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
              {historyFetchedAt && (
                <span>
                  更新于{' '}
                  {new Date(historyFetchedAt).toLocaleTimeString('zh-CN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6 text-muted-foreground hover:text-foreground"
                onClick={retryHistory}
                disabled={historyLoading}
                aria-label="刷新历史数据"
                title="刷新历史数据"
              >
                <RefreshCw
                  className={cn('size-3', historyLoading && 'animate-spin')}
                />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="px-4 sm:px-5">
            <HistoryChartLazy
              history={history}
              hours={hours}
              onHoursChange={setHours}
              loading={historyLoading}
              error={historyError}
              onRetry={retryHistory}
              authorized={config?.authorization === true}
              showThreeNet={visibility.showThreeNet}
              netNames={netNames}
              historyFetchedAt={historyFetchedAt}
              expectedIntervalMs={expectedIntervalMs}
            />
          </CardContent>
        </Card>

        {/* ⑤ 断线记录（与图表共享同一空档阈值） */}
        <Card
          className={cn(
            'shadow-none',
            outageAnalysis.outages.length === 0 && 'gap-0 py-3.5'
          )}
        >
          {outageAnalysis.outages.length === 0 ? (
            <CardContent className="flex flex-wrap items-center justify-between gap-2 px-4 text-xs sm:px-5 sm:text-sm">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={cn(
                    'size-4 shrink-0',
                    outageAnalysis.status === 'ok'
                      ? 'text-[var(--status-online-dot)]'
                      : 'text-muted-foreground'
                  )}
                />
                <span className="font-medium text-foreground">断线记录</span>
                <span className="text-muted-foreground">
                  {historyLoading
                    ? '正在分析历史采样…'
                    : historyError
                      ? '历史数据加载失败，暂无法评估断线'
                      : outageAnalysis.status === 'insufficient'
                        ? '当前时间范围采样不足，无法判断'
                        : '当前时间范围无断线 / 上报中断'}
                </span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                阈值随采样间隔自适应
              </span>
            </CardContent>
          ) : (
            <>
              <CardHeader className="px-4 pb-0 sm:px-5">
                <CardTitle className="flex items-center justify-between text-sm font-semibold text-foreground">
                  <span>断线记录（{outageAnalysis.outages.length} 次）</span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    按历史采样空档估算
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 sm:px-5">
                <ScrollArea className="max-h-72">
                  <div className="space-y-2 pr-1">
                    {outageAnalysis.outages.map((o, i) => (
                      <div
                        key={`${o.start}-${i}`}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={cn(
                              'inline-block size-2 shrink-0 rounded-full bg-destructive',
                              o.ongoing &&
                                'animate-pulse motion-reduce:animate-none'
                            )}
                          />
                          <span className="tabular-nums">
                            {new Date(o.start).toLocaleString('zh-CN')} —{' '}
                            {o.ongoing && hours <= 24
                              ? '至今'
                              : new Date(o.end).toLocaleString('zh-CN')}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {formatDuration(o.end - o.start)}
                        </span>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </CardContent>
            </>
          )}
        </Card>

        {/* ⑥ 计费与月度流量（底部独立横卡：桌面左计费、右月流量配额） */}
        {hasBillingInfo && (
          <Card className="gap-0 py-4 shadow-none">
            <CardContent className="space-y-3 px-4 sm:px-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <BadgeDollarSign className="size-4 text-muted-foreground" />
                <span>计费与月度流量</span>
              </div>

              <div
                className={cn(
                  'grid grid-cols-1 gap-x-8 gap-y-3',
                  hasBillingLeft && visibility.showTraffic && 'lg:grid-cols-2'
                )}
              >
                {hasBillingLeft && (
                  <div className="divide-y divide-border/50">
                    {hasPrice && <DetailRow label="价格" value={priceText} />}
                    {visibility.showValue && remainingValue > 0 && (
                      <DetailRow
                        label="剩余价值"
                        value={formatCNY(remainingValue)}
                      />
                    )}
                    {hasExpire && (
                      <DetailRow
                        label="到期时间"
                        value={
                          expiry.tone === 'destructive'
                            ? expiry.text
                            : expiry.text === '永久'
                              ? server.expire_date
                                ? `${server.expire_date}（永久）`
                                : '永久'
                              : `${server.expire_date}（${expiry.text}）`
                        }
                        valueClassName={
                          expiry.tone === 'destructive'
                            ? 'text-destructive'
                            : expiry.tone === 'warning'
                              ? 'text-[var(--status-warning-foreground)]'
                              : undefined
                        }
                      />
                    )}
                    {(hasPrice || hasExpire) && (
                      <DetailRow
                        label="自动续费"
                        value={isFlagEnabled(server.auto_renewal) ? '是' : '否'}
                      />
                    )}
                  </div>
                )}

                {visibility.showTraffic && (
                  <div className="flex flex-col justify-between space-y-2.5">
                    <div className="divide-y divide-border/50">
                      <DetailRow
                        label="本月流量"
                        value={
                          limitBytes
                            ? `${formatBytes(usedBytes)} / ${formatBytes(limitBytes)}`
                            : `${formatBytes(usedBytes)} / 无限`
                        }
                      />
                      {server.reset_day ? (
                        <DetailRow
                          label="重置日期"
                          value={`每月 ${server.reset_day} 日`}
                        />
                      ) : null}
                    </div>

                    {limitBytes && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                          <span>月流量配额</span>
                          <span
                            className={cn(
                              'font-medium',
                              trafficPercent >= 100
                                ? 'text-destructive'
                                : 'text-foreground'
                            )}
                          >
                            {formatTrafficPercent(trafficPercent)}
                          </span>
                        </div>
                        <Progress
                          value={Math.min(100, trafficPercent)}
                          aria-label={`月流量配额 ${formatTrafficPercent(trafficPercent)}`}
                          indicatorClassName={getUsageBarClass(trafficPercent)}
                          className="h-[3px]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      <Footer
        version={config?.version}
        text={
          typeof config?.theme_options?.footer === 'string'
            ? config.theme_options.footer
            : ''
        }
      />
    </div>
  )
}
