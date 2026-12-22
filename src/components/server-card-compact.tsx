import * as React from 'react'
import { Globe } from 'lucide-react'
import { Link } from 'react-router-dom'

import { OsIcon } from '@/components/os-icon'
import { ServerGroupTag } from '@/components/server-group-tag'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { assetUrl } from '@/lib/api'
import { formatCNY } from '@/lib/finance'
import {
  filterDisplayTags,
  formatBytes,
  formatExpiry,
  formatGroupTag,
  formatLossPercent,
  formatMB,
  formatPrice,
  formatSpeed,
  formatSpeedCompact,
  formatUptime,
  getUsageBarClass,
  parseServerTags,
  timeAgo,
  trafficLimitBytes,
  trafficUsedBytes,
  usedPercent,
} from '@/lib/format'
import {
  buildLiveCarriers,
  lossLevel,
  selectCompactCarriers,
  type NetNames,
} from '@/lib/three-net'
import type { Server } from '@/lib/types'
import { cn } from '@/lib/utils'

let detailPreloaded = false
let preloadTimer: ReturnType<typeof setTimeout> | null = null

function schedulePreloadServerDetail() {
  if (detailPreloaded || preloadTimer) return
  preloadTimer = setTimeout(() => {
    preloadTimer = null
    if (detailPreloaded) return
    detailPreloaded = true
    void import('@/pages/server-detail')
  }, 180)
}

function cancelPreloadServerDetail() {
  if (!preloadTimer) return
  clearTimeout(preloadTimer)
  preloadTimer = null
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
  return (
    <Progress
      value={safe}
      aria-label={`${label} ${safe.toFixed(0)}%`}
      indicatorClassName={getUsageBarClass(safe)}
      className="mt-1 h-[3px] rounded-full bg-muted"
    />
  )
}

const MAX_COMPACT_TAGS = 3

function ServerCardCompactBase({
  server,
  online,
  now,
  showGroupTag = true,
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
  showGroupTag?: boolean
  showPrice?: boolean
  showExpire?: boolean
  showValue?: boolean
  remainingValue?: number
  showTraffic?: boolean
  showThreeNet?: boolean
  netNames?: NetNames
}) {
  const href = `/server/${encodeURIComponent(server.id)}`

  // 离线节点：压成克制的单行横条（保留实底材质，不混用 hover:bg-* 破坏 .surface-card）
  if (!online) {
    return (
      <Link
        to={href}
        state={{ fromDashboard: true }}
        onPointerEnter={schedulePreloadServerDetail}
        onPointerLeave={cancelPreloadServerDetail}
        onFocus={schedulePreloadServerDetail}
        className="group block"
      >
        <Card className="flex-row items-center justify-between gap-3 px-4 py-3 shadow-none transition-[border-color,box-shadow] duration-150 hover:border-destructive/50 hover:shadow-xs">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="size-2 shrink-0 rounded-full bg-destructive"
              aria-hidden="true"
            />
            <MiniFlag region={server.region} />
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 truncate text-sm font-medium text-muted-foreground">
                {server.name}
              </span>
              {showGroupTag && <ServerGroupTag group={server.server_group} />}
            </div>
          </div>
          <span className="shrink-0 text-xs text-destructive/90 tabular-nums">
            {server.last_updated
              ? `离线 · ${timeAgo(server.last_updated, now)}`
              : '离线'}
          </span>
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
  const hasExpire = Boolean(showExpire && server.expire_date?.trim())
  const expiry = hasExpire ? formatExpiry(server.expire_date, now) : null
  const urgentExpiry =
    expiry && (expiry.tone === 'destructive' || expiry.tone === 'warning')
      ? expiry
      : null

  const allCarriers = showThreeNet ? buildLiveCarriers(server, netNames) : []
  const { visible: carriers, hiddenCount: hiddenCarrierCount } =
    selectCompactCarriers(allCarriers, 4)

  // 计费副行按优先级排列：临期/过期预警优先，其次价格、正常到期、剩余价值
  const secondaryBilling: string[] = []
  if (showPrice) {
    const p = formatPrice(server.price, server.currency, server.billing_cycle)
    if (p && p !== '-') secondaryBilling.push(p)
  }
  if (expiry && !urgentExpiry) {
    secondaryBilling.push(expiry.text)
  }
  if (showValue && remainingValue > 0) {
    secondaryBilling.push(`余 ${formatCNY(remainingValue)}`)
  }
  const hasBillingLine = Boolean(urgentExpiry || secondaryBilling.length > 0)
  const visibleGroup = showGroupTag ? formatGroupTag(server.server_group) : null
  const tags = filterDisplayTags(parseServerTags(server.tags), visibleGroup)
  const visibleTags = tags.slice(0, MAX_COMPACT_TAGS)
  const hiddenTagCount = Math.max(0, tags.length - visibleTags.length)

  const hasSubRow =
    showTraffic || carriers.length > 0 || Boolean(server.boot_time) || tags.length > 0

  return (
    <Link
      to={href}
      state={{ fromDashboard: true }}
      onPointerEnter={schedulePreloadServerDetail}
      onPointerLeave={cancelPreloadServerDetail}
      onFocus={schedulePreloadServerDetail}
      className="group block"
    >
      <Card className="gap-0 px-4 py-3.5 shadow-none transition-[border-color,box-shadow] duration-150 hover:border-foreground/25 hover:shadow-xs sm:px-5">
        {/* 主行：左名称/计费，右 5 列紧凑实时指标（使用紧凑速率格式，绝不截断单位） */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:w-44 sm:shrink-0 md:w-48 xl:w-44">
            <span
              className="size-2 shrink-0 rounded-full bg-[var(--status-online-dot)]"
              aria-hidden="true"
            />
            <span className="sr-only">在线</span>
            <MiniFlag region={server.region} />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="min-w-0 truncate text-sm font-semibold tracking-tight"
                  title={server.name}
                >
                  {server.name}
                </span>
                {showGroupTag && (
                  <ServerGroupTag
                    group={server.server_group}
                    className="max-w-16"
                  />
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground tabular-nums">
                {hasBillingLine ? (
                  <span className="truncate">
                    {urgentExpiry && (
                      <span
                        className={cn(
                          'font-medium',
                          urgentExpiry.tone === 'destructive'
                            ? 'text-destructive'
                            : 'text-[var(--status-warning-foreground)]'
                        )}
                      >
                        {urgentExpiry.text}
                      </span>
                    )}
                    {urgentExpiry && secondaryBilling.length > 0 ? ' · ' : ''}
                    {secondaryBilling.join(' · ')}
                  </span>
                ) : (
                  <>
                    <OsIcon os={server.os} className="size-3 shrink-0" />
                    <span className="truncate">
                      {server.os || '未知系统'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="grid flex-1 grid-cols-[1fr_1fr_1fr_auto_auto] items-start gap-2.5 sm:gap-3">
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
              <div className="text-[11px] text-muted-foreground">磁盘</div>
              <div className="text-xs font-semibold tabular-nums">
                {diskPercent.toFixed(0)}%
              </div>
              <MiniUsageBar value={diskPercent} label="磁盘" />
            </div>

            <div
              className="min-w-[52px] text-right sm:min-w-[56px]"
              title={`下行 ${formatSpeed(server.net_in_speed)}`}
            >
              <div className="text-[11px] text-muted-foreground">下行</div>
              <div className="whitespace-nowrap text-xs font-semibold tabular-nums">
                {formatSpeedCompact(server.net_in_speed)}
              </div>
            </div>

            <div
              className="min-w-[52px] text-right sm:min-w-[56px]"
              title={`上行 ${formatSpeed(server.net_out_speed)}`}
            >
              <div className="text-[11px] text-muted-foreground">上行</div>
              <div className="whitespace-nowrap text-xs font-semibold tabular-nums">
                {formatSpeedCompact(server.net_out_speed)}
              </div>
            </div>
          </div>
        </div>

        {/* 次要底行：固定对齐结构，手机端 2×2、桌面端 1×4 */}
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
              <div className="flex items-center gap-2">
                <div
                  className={cn(
                    'grid min-w-0 flex-1 gap-x-4 gap-y-1',
                    carriers.length <= 2
                      ? 'grid-cols-2'
                      : 'grid-cols-2 sm:grid-cols-4 sm:gap-x-3'
                  )}
                >
                  {carriers.map((c) => (
                    <div
                      key={c.key}
                      className="flex items-baseline justify-between gap-1.5"
                    >
                      <span className="truncate">{c.label}</span>
                      <span className="inline-flex shrink-0 items-baseline gap-1">
                        {c.loss !== null && c.loss > 0 && (
                          <span
                            className={cn(
                              'text-[10px] font-medium',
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
                              : 'text-foreground/90'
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
                {hiddenCarrierCount > 0 && (
                  <span
                    className="shrink-0 text-[10px] text-muted-foreground"
                    title={`另有 ${hiddenCarrierCount} 条扩展探测线路，点击查看详情`}
                  >
                    +{hiddenCarrierCount}
                  </span>
                )}
              </div>
            )}

            {visibleTags.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-1 pt-0.5"
                title={hiddenTagCount > 0 ? tags.join(' / ') : undefined}
              >
                {visibleTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex max-w-28 items-center truncate rounded bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium leading-none text-muted-foreground"
                  >
                    {tag}
                  </span>
                ))}
                {hiddenTagCount > 0 && (
                  <span className="text-[10px] text-muted-foreground">
                    +{hiddenTagCount}
                  </span>
                )}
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
    <Card className="gap-0 px-4 py-3.5 shadow-none sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-center gap-2.5 sm:w-40 md:w-44 xl:w-40">
          <Skeleton className="size-2 rounded-full" />
          <Skeleton className="h-3.5 w-5 rounded-[2px]" />
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-2.5 w-16" />
          </div>
        </div>
        <div className="grid flex-1 grid-cols-5 gap-2.5 sm:gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-2.5 w-7" />
              <Skeleton className="h-3.5 w-10" />
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}
