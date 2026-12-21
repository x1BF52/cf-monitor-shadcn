import * as React from 'react'

import {
  Activity,
  ArrowLeft,
  BadgeDollarSign,
  CheckCircle2,
  Cpu,
  HardDrive,
  MemoryStick,
  RefreshCw,
} from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import { DetailSkeleton } from '@/components/detail-skeleton'
import { Footer } from '@/components/footer'
import { HistoryChart } from '@/components/history-chart'
import { MetricBar } from '@/components/metric-bar'
import { OsIcon } from '@/components/os-icon'
import { SiteHeader } from '@/components/site-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { useApp } from '@/hooks/use-app'
import { useNow } from '@/hooks/use-now'
import { useServerDetail } from '@/hooks/use-server-detail'
import { formatCNY, remainingValueCNY } from '@/lib/finance'
import {
  formatBytes,
  formatExpiry,
  formatMB,
  formatPrice,
  formatSpeed,
  formatTrafficPercent,
  formatUptime,
  isOnline,
  timeAgo,
  trafficLimitBytes,
  trafficUsedBytes,
  usedPercent,
} from '@/lib/format'
import { analyzeOutages, formatDuration } from '@/lib/outages'
import { cn } from '@/lib/utils'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="truncate text-right font-medium tabular-nums">
        {value}
      </span>
    </div>
  )
}

export function ServerDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { config, visibility, netNames, rates } = useApp()
  const now = useNow(15_000)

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
    retryServer,
    retryHistory,
  } = useServerDetail(id, 1)

  const handleBack = React.useCallback(() => {
    const state = location.state as { fromDashboard?: boolean } | null
    if (state?.fromDashboard) {
      navigate(-1)
    } else {
      navigate('/')
    }
  }, [location.state, navigate])

  const online = server ? isOnline(server, now) : false

  const outageAnalysis = React.useMemo(() => {
    if (historyLoading || historyError) {
      return { status: 'insufficient' as const, outages: [] }
    }
    const anchorNow = historyFetchedAt ?? now
    const windowStart = anchorNow - hours * 3_600_000
    const serverCreated = server?.timestamp ?? 0
    const from = Math.min(Math.max(serverCreated, windowStart), anchorNow)
    const expectedIntervalMs =
      server?.report_interval && server.report_interval > 0
        ? server.report_interval * 1000
        : undefined
    return analyzeOutages(history, from, anchorNow, {
      isLiveOnline: online,
      snapshotEnd: historyFetchedAt ?? undefined,
      expectedIntervalMs,
    })
  }, [
    history,
    historyLoading,
    historyError,
    historyFetchedAt,
    hours,
    now,
    online,
    server?.timestamp,
    server?.report_interval,
  ])

  if (!id) return null

  if (!server) {
    if (serverError) {
      return (
        <div className="mx-auto w-full max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8">
          <SiteHeader
            leading={
              <Button
                variant="outline"
                size="icon"
                onClick={handleBack}
                aria-label="返回"
              >
                <ArrowLeft className="size-4" />
              </Button>
            }
            title="节点详情"
            subtitle="加载失败"
          />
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
      ? server.cpu
      : 0
  const ramPercent = usedPercent(server.ram_used, server.ram_total)
  const diskPercent = usedPercent(server.disk_used, server.disk_total)
  const swapPercent = usedPercent(server.swap_used, server.swap_total)

  const limitBytes = trafficLimitBytes(server.traffic_limit)
  const usedBytes = trafficUsedBytes(server)
  const trafficPercent = limitBytes
    ? Math.min(100, (usedBytes / limitBytes) * 100)
    : 0
  const expiry = formatExpiry(server.expire_date, now)
  const remainingValue = visibility.showValue
    ? remainingValueCNY(server, rates, now)
    : 0
  const tags = (server.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

  const showBillingCard =
    visibility.showPrice ||
    visibility.showExpire ||
    visibility.showTraffic ||
    tags.length > 0

  return (
    <div className="mx-auto w-full max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8">
      <SiteHeader
        leading={
          <Button
            variant="outline"
            size="icon"
            onClick={handleBack}
            aria-label="返回"
            className="shrink-0"
          >
            <ArrowLeft className="size-4" />
          </Button>
        }
        title={server.name}
        badge={
          <Badge variant={online ? 'success' : 'destructive'}>
            {online && (
              <span
                className="size-1.5 rounded-full bg-[var(--status-online-dot)]"
                aria-hidden="true"
              />
            )}
            {online ? '在线' : '离线'}
          </Badge>
        }
        subtitle={
          <>
            {server.server_group || '未分组'}
            {server.region ? ` · ${server.region}` : ''}
            {` · 更新于 ${timeAgo(server.last_updated, now)}`}
          </>
        }
      />

      <div className="space-y-4">
        {/* 1. 核心诊断：实时资源与运行状态 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-0">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Cpu className="size-4 text-muted-foreground" /> 资源占用
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <MetricBar
                label="CPU"
                percent={cpu}
                value={`${cpu.toFixed(1)}%`}
              />
              <MetricBar
                label="内存"
                detail={`${formatMB(server.ram_used)} / ${formatMB(server.ram_total)}`}
                percent={ramPercent}
                value={`${ramPercent.toFixed(0)}%`}
              />
              <MetricBar
                label="磁盘"
                detail={`${formatMB(server.disk_used)} / ${formatMB(server.disk_total)}`}
                percent={diskPercent}
                value={`${diskPercent.toFixed(0)}%`}
              />
              <MetricBar
                label="Swap"
                detail={`${formatMB(server.swap_used)} / ${formatMB(server.swap_total)}`}
                percent={swapPercent}
                value={`${swapPercent.toFixed(0)}%`}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-0">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <HardDrive className="size-4 text-muted-foreground" /> 运行状态
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Stat label="下行速率" value={formatSpeed(server.net_in_speed)} />
              <Stat label="上行速率" value={formatSpeed(server.net_out_speed)} />
              <Stat label="累计下载" value={formatBytes(server.net_rx)} />
              <Stat label="累计上传" value={formatBytes(server.net_tx)} />
              <Separator className="my-2" />
              <Stat label="负载 (1/5/15)" value={server.load_avg || '-'} />
              <Stat label="进程数" value={`${server.processes ?? '-'}`} />
              <Stat
                label="TCP / UDP"
                value={`${server.tcp_conn ?? '-'} / ${server.udp_conn ?? '-'}`}
              />
              <Stat
                label="运行时长"
                value={formatUptime(server.boot_time, now)}
              />
            </CardContent>
          </Card>
        </div>

        {/* 2. 历史趋势（排障优先前置） */}
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Activity className="size-4 text-muted-foreground" /> 历史指标
            </CardTitle>
          </CardHeader>
          <CardContent>
            <HistoryChart
              history={history}
              hours={hours}
              onHoursChange={setHours}
              loading={historyLoading}
              error={historyError}
              onRetry={retryHistory}
              authorized={config?.authorization}
              showThreeNet={visibility.showThreeNet}
              netNames={netNames}
            />
          </CardContent>
        </Card>

        {/* 3. 断线记录（无断线时紧凑单行，有记录时展开明细） */}
        <Card className={cn(outageAnalysis.outages.length === 0 && 'gap-0 py-3.5')}>
          {outageAnalysis.outages.length === 0 ? (
            <CardContent className="flex flex-wrap items-center justify-between gap-2 text-sm">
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
              <CardHeader className="pb-0">
                <CardTitle className="flex items-center justify-between text-sm font-semibold text-foreground">
                  <span>断线记录（{outageAnalysis.outages.length} 次）</span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    按历史采样空档估算
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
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
                            {o.ongoing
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

        {/* 4. 计费与流量（遵循统一显示策略） */}
        {showBillingCard && (
          <Card>
            <CardHeader className="pb-0">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <BadgeDollarSign className="size-4 text-muted-foreground" />{' '}
                计费与流量
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 gap-y-2.5 sm:grid-cols-2 sm:gap-x-10">
                {visibility.showPrice && (
                  <Stat
                    label="价格"
                    value={formatPrice(
                      server.price,
                      server.currency,
                      server.billing_cycle
                    )}
                  />
                )}
                {visibility.showValue && remainingValue > 0 && (
                  <Stat label="剩余价值" value={formatCNY(remainingValue)} />
                )}
                {visibility.showExpire && (
                  <Stat
                    label="到期"
                    value={
                      expiry.tone === 'destructive'
                        ? expiry.text
                        : expiry.text === '永久'
                          ? server.expire_date || '永久'
                          : `${server.expire_date}（${expiry.text}）`
                    }
                  />
                )}
                {(visibility.showPrice || visibility.showExpire) && (
                  <Stat
                    label="自动续费"
                    value={String(server.auto_renewal) === '1' ? '是' : '否'}
                  />
                )}
                {visibility.showTraffic && (
                  <Stat
                    label="本月流量"
                    value={
                      limitBytes
                        ? `${formatBytes(usedBytes)} / ${formatBytes(limitBytes)}`
                        : `${formatBytes(usedBytes)} / 无限`
                    }
                  />
                )}
              </div>
              {visibility.showTraffic && limitBytes && (
                <>
                  <Separator />
                  <MetricBar
                    label="流量使用"
                    percent={trafficPercent}
                    value={formatTrafficPercent(trafficPercent)}
                  />
                </>
              )}
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {tags.map((tag) => (
                    <Badge key={tag} variant="secondary">
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* 5. 系统信息 */}
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <MemoryStick className="size-4 text-muted-foreground" /> 系统信息
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-y-2.5 sm:grid-cols-2 sm:gap-x-10">
            <div className="flex items-center justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">操作系统</span>
              <span className="flex min-w-0 items-center gap-1.5 font-medium">
                <OsIcon os={server.os} />
                <span className="truncate">{server.os || '-'}</span>
              </span>
            </div>
            <Stat label="内核" value={server.kernel_version || '-'} />
            <Stat label="架构" value={server.arch || '-'} />
            <Stat
              label="CPU"
              value={
                server.cpu_info
                  ? `${server.cpu_info}${server.cpu_cores ? ` · ${server.cpu_cores} 核` : ''}`
                  : '-'
              }
            />
            <Stat label="探针版本" value={server.agent_version || '-'} />
            <Stat
              label="IPv4 / IPv6"
              value={`${server.ip_v4 ? '有' : '无'} / ${server.ip_v6 ? '有' : '无'}`}
            />
          </CardContent>
        </Card>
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
