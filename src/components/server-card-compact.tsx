import * as React from 'react'
import { Globe } from 'lucide-react'
import { Link } from 'react-router-dom'

import { OsIcon } from '@/components/os-icon'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { assetUrl } from '@/lib/api'
import { formatCNY } from '@/lib/finance'
import {
  formatBytes,
  formatExpiry,
  formatMB,
  formatPrice,
  formatSpeed,
  formatUptime,
  trafficLimitBytes,
  trafficUsedBytes,
  usedPercent,
} from '@/lib/format'
import {
  buildServerCarriers,
  lossLevel,
} from '@/lib/three-net'
import type { Server } from '@/lib/types'
import { cn } from '@/lib/utils'

let detailPreloaded = false
function preloadServerDetail() {
  if (detailPreloaded) return
  detailPreloaded = true
  void import('@/pages/server-detail')
}

function flagUrl(region?: string): string | null {
  if (!region) return null
  const code = region.trim().toLowerCase()
  if (!/^[a-z]{2}$/.test(code)) return null
  return assetUrl(`/flags/${code}.svg`)
}

function MiniFlag({ region }: { region?: string }) {
  const url = flagUrl(region)
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null)
  if (!region) return <Globe className="size-3.5 shrink-0 text-muted-foreground" />
  if (!url || failedUrl === url) {
    return (
      <span className="inline-flex h-3.5 shrink-0 items-center rounded border px-1 text-[9px] font-medium text-muted-foreground">
        {region}
      </span>
    )
  }
  return (
    <img
      src={url}
      alt={region}
      className="h-3.5 w-5 shrink-0 rounded-[2px] object-cover"
      loading="lazy"
      onError={() => setFailedUrl(url)}
    />
  )
}

function MiniUsageBar({ value, label }: { value: number; label: string }) {
  const safe = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  const tone =
    safe >= 90
      ? 'bg-destructive'
      : safe >= 70
        ? 'bg-warning'
        : 'bg-[var(--ping-good)]'

  return (
    <Progress
      value={safe}
      aria-label={`${label} ${safe.toFixed(0)}%`}
      indicatorClassName={tone}
      className="mt-1 h-[3px] rounded-full bg-muted"
    />
  )
}

function ServerCardCompactBase({
  server,
  online,
  now,
  showPrice = true,
  showExpire = true,
  showValue = true,
  remainingValue = 0,
  showTraffic = true,
  showThreeNet = false,
  netNames = { ct: '电信', cu: '联通', cm: '移动', bd: 'BGP' },
}: {
  server: Server
  online: boolean
  now: number
  showPrice?: boolean
  showExpire?: boolean
  showValue?: boolean
  remainingValue?: number
  showTraffic?: boolean
  showThreeNet?: boolean
  netNames?: { ct: string; cu: string; cm: string; bd: string }
}) {
  const href = `/server/${encodeURIComponent(server.id)}`

  // 离线节点：压成一条克制的 44px 单行横条（哪吒默认风）
  if (!online) {
    return (
      <Link
        to={href}
        state={{ fromDashboard: true }}
        onPointerEnter={preloadServerDetail}
        onFocus={preloadServerDetail}
        className="group block"
      >
        <Card className="flex-row items-center justify-between gap-3 px-4 py-3 shadow-none transition-[border-color,background-color] duration-150 hover:border-destructive/40 hover:bg-accent/30">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="size-2 shrink-0 rounded-full bg-destructive"
              aria-hidden="true"
            />
            <MiniFlag region={server.region} />
            <span className="truncate text-sm font-medium text-muted-foreground">
              {server.name}
            </span>
          </div>
          <span className="shrink-0 text-xs text-destructive/90">离线</span>
        </Card>
      </Link>
    )
  }

  const cpu =
    typeof server.cpu === 'number' && Number.isFinite(server.cpu)
      ? server.cpu
      : 0
  const ramPercent = usedPercent(server.ram_used, server.ram_total)
  const diskPercent = usedPercent(server.disk_used, server.disk_total)
  const limitBytes = trafficLimitBytes(server.traffic_limit)
  const usedBytes = trafficUsedBytes(server)
  const expiry = formatExpiry(server.expire_date, now)

  const carriers = showThreeNet
    ? buildServerCarriers(server, netNames, { bucketCount: 12, windowHours: 2 }).filter(
        (c) => c.ping.kind === 'ok' || c.ping.kind === 'timeout'
      )
    : []

  const billingParts: string[] = []
  if (showPrice) {
    const p = formatPrice(server.price, server.currency, server.billing_cycle)
    if (p && p !== '-') billingParts.push(p)
  }
  if (showExpire) {
    billingParts.push(expiry.text)
  }
  if (showValue && remainingValue > 0) {
    billingParts.push(`余 ${formatCNY(remainingValue)}`)
  }

  const hasSubRow =
    showTraffic || carriers.length > 0 || Boolean(server.boot_time)

  return (
    <Link
      to={href}
      state={{ fromDashboard: true }}
      onPointerEnter={preloadServerDetail}
      onFocus={preloadServerDetail}
      className="group block"
    >
      <Card className="gap-0 px-4 py-3.5 shadow-none transition-[border-color,box-shadow] duration-150 hover:border-foreground/25 hover:shadow-xs sm:px-5">
        {/* 主行：左名称/计费，右 5 列紧凑实时指标（给下行/上行更宽列比，避免桌面端速率截断） */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:w-36 sm:shrink-0 md:w-40">
            <span
              className="size-2 shrink-0 rounded-full bg-[var(--status-online-dot)]"
              aria-hidden="true"
            />
            <MiniFlag region={server.region} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-semibold tracking-tight">
                  {server.name}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-muted-foreground tabular-nums">
                {billingParts.length > 0 ? (
                  <span className="truncate">{billingParts.join(' · ')}</span>
                ) : (
                  <>
                    <OsIcon os={server.os} className="size-3 shrink-0" />
                    <span className="truncate">
                      {server.server_group || server.os || '未分组'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="grid flex-1 grid-cols-[1fr_1fr_1fr_1.25fr_1.25fr] items-start gap-2">
            <div className="min-w-0">
              <div className="text-[11px] text-muted-foreground">CPU</div>
              <div className="text-xs font-semibold tabular-nums">
                {cpu.toFixed(1)}%
              </div>
              <MiniUsageBar value={cpu} label="CPU" />
            </div>

            <div
              className="min-w-0"
              title={`${formatMB(server.ram_used)} / ${formatMB(server.ram_total)}`}
            >
              <div className="text-[11px] text-muted-foreground">内存</div>
              <div className="text-xs font-semibold tabular-nums">
                {ramPercent.toFixed(0)}%
              </div>
              <MiniUsageBar value={ramPercent} label="内存" />
            </div>

            <div
              className="min-w-0"
              title={`${formatMB(server.disk_used)} / ${formatMB(server.disk_total)}`}
            >
              <div className="text-[11px] text-muted-foreground">存储</div>
              <div className="text-xs font-semibold tabular-nums">
                {diskPercent.toFixed(0)}%
              </div>
              <MiniUsageBar value={diskPercent} label="存储" />
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-muted-foreground">下行</div>
              <div className="truncate text-xs font-semibold tabular-nums">
                {formatSpeed(server.net_in_speed)}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-muted-foreground">上行</div>
              <div className="truncate text-xs font-semibold tabular-nums">
                {formatSpeed(server.net_out_speed)}
              </div>
            </div>
          </div>
        </div>

        {/* 次要底行：固定对齐结构，手机端 2×2、桌面端 1×4，消除丢包徽章导致的随机换行 */}
        {hasSubRow && (
          <div className="mt-2.5 space-y-1.5 border-t border-border/50 pt-2 text-[11px] text-muted-foreground tabular-nums">
            {(showTraffic || Boolean(server.boot_time)) && (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">
                  {showTraffic ? (
                    <>
                      流量{' '}
                      <span className="text-foreground/85">
                        {limitBytes
                          ? `${formatBytes(usedBytes)} / ${formatBytes(limitBytes)}`
                          : formatBytes(usedBytes)}
                      </span>
                    </>
                  ) : (
                    ''
                  )}
                </span>
                {server.boot_time ? (
                  <span className="shrink-0">
                    运行 {formatUptime(server.boot_time, now)}
                  </span>
                ) : null}
              </div>
            )}

            {carriers.length > 0 && (
              <div
                className={cn(
                  'grid gap-x-4 gap-y-1',
                  carriers.length <= 2
                    ? 'grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-4 sm:gap-x-3'
                )}
              >
                {carriers.map((c) => (
                  <div
                    key={c.key}
                    className="flex items-baseline justify-between gap-1 sm:justify-start sm:gap-1.5"
                  >
                    <span className="truncate">{c.label}</span>
                    <span className="inline-flex shrink-0 items-baseline gap-1">
                      <span
                        className={cn(
                          'font-medium',
                          c.ping.kind === 'timeout'
                            ? 'text-[var(--ping-bad)]'
                            : 'text-foreground/90'
                        )}
                      >
                        {c.ping.kind === 'timeout'
                          ? '超时'
                          : `${Math.round(c.ping.value ?? 0)}ms`}
                      </span>
                      {c.loss !== null && c.loss > 0 && (
                        <span
                          className={cn(
                            'text-[10px] font-medium',
                            lossLevel(c.loss) === 'bad'
                              ? 'text-[var(--ping-bad)]'
                              : 'text-[var(--ping-warn)]'
                          )}
                        >
                          {c.loss % 1 === 0 ? c.loss : c.loss.toFixed(1)}%
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>
    </Link>
  )
}

export const ServerCardCompact = React.memo(ServerCardCompactBase)

export function ServerCardCompactSkeleton() {
  return (
    <Card className="gap-0 px-4 py-3 shadow-none">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5 sm:w-44">
          <Skeleton className="size-2 rounded-full" />
          <Skeleton className="h-3.5 w-5 rounded-[2px]" />
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-2.5 w-16" />
          </div>
        </div>
        <div className="grid flex-1 grid-cols-5 gap-2 sm:gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-2.5 w-7" />
              <Skeleton className="h-3 w-10" />
              {i < 3 && <Skeleton className="h-[3px] w-full rounded-full" />}
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}
