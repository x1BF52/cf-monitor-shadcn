import * as React from 'react'
import { Globe } from 'lucide-react'
import { Link } from 'react-router-dom'

import { ServerGroupTag } from '@/components/server-group-tag'
import { MetricBar } from '@/components/metric-bar'
import { OsIcon } from '@/components/os-icon'
import { RingGauge } from '@/components/ring-gauge'
import { ThreeNetPanel } from '@/components/three-net-panel'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { assetUrl } from '@/lib/api'
import { formatCNY } from '@/lib/finance'
import {
  filterDisplayTags,
  formatBytes,
  formatExpiry,
  formatGroupTag,
  formatMB,
  formatPrice,
  formatSpeed,
  formatTrafficPercent,
  formatUptime,
  parseServerTags,
  trafficLimitBytes,
  trafficPercentRaw,
  trafficUsedBytes,
  usedPercent,
} from '@/lib/format'
import type { NetNames } from '@/lib/three-net'
import type { Server } from '@/lib/types'
import { cn } from '@/lib/utils'

function flagUrl(region?: string): string | null {
  if (!region) return null
  const code = region.trim().toLowerCase()
  if (!/^[a-z]{2}$/.test(code)) return null
  return assetUrl(`/flags/${code}.svg`)
}

function Flag({ region }: { region?: string }) {
  const url = flagUrl(region)
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null)
  if (!region) return <Globe className="size-4 shrink-0 text-muted-foreground" />
  if (!url || failedUrl === url) {
    return (
      <Badge variant="outline" className="shrink-0 text-[10px]">
        {region}
      </Badge>
    )
  }
  return (
    <img
      src={url}
      alt={region}
      className="h-4 w-6 shrink-0 rounded-[2px] object-cover"
      loading="lazy"
      onError={() => setFailedUrl(url)}
    />
  )
}

const EXPIRY_TONE: Record<string, string> = {
  muted: 'text-muted-foreground',
  warning: 'text-[var(--status-warning-foreground)]',
  destructive: 'text-destructive',
}

function ServerCardBase({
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
  pingStyle = 'strip',
  latencyWindow,
  variant = 'grid',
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
  pingStyle?: 'strip' | 'sparkline'
  latencyWindow?: { points: number; hours: number }
  variant?: 'grid' | 'ring'
  netNames?: NetNames
}) {
  const cpu =
    typeof server.cpu === 'number' && Number.isFinite(server.cpu)
      ? server.cpu
      : 0
  const ramPercent = usedPercent(server.ram_used, server.ram_total)
  const diskPercent = usedPercent(server.disk_used, server.disk_total)

  const limitBytes = trafficLimitBytes(server.traffic_limit)
  const usedBytes = trafficUsedBytes(server)
  const trafficPercent = trafficPercentRaw(usedBytes, limitBytes)
  const expiry = formatExpiry(server.expire_date, now)
  const priceText = showPrice
    ? formatPrice(server.price, server.currency, server.billing_cycle)
    : ''
  const hasPrice = Boolean(priceText && priceText !== '-')
  const hasExpire = Boolean(showExpire && expiry.text)
  const visibleGroup = showGroupTag ? formatGroupTag(server.server_group) : null
  const tags = filterDisplayTags(parseServerTags(server.tags), visibleGroup)

  const showBilling = hasPrice || hasExpire

  return (
    <Link
      to={`/server/${encodeURIComponent(server.id)}`}
      state={{ fromDashboard: true }}
      className="group block h-full"
    >
      <Card
        className={cn(
          'h-full gap-3.5 py-4 shadow-none transition-[border-color,box-shadow] duration-150 group-hover:border-foreground/25 group-hover:shadow-xs',
          !online && 'border-destructive/30'
        )}
      >
      <CardHeader className="px-4 pb-0 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Flag region={server.region} />
            <div className="flex min-w-0 items-center gap-1.5">
              <div
                className={cn(
                  'min-w-0 truncate font-semibold leading-tight',
                  !online && 'text-muted-foreground'
                )}
                title={server.name}
              >
                {server.name}
              </div>
              {showGroupTag && <ServerGroupTag group={server.server_group} />}
            </div>
          </div>
          <Badge variant={online ? 'success' : 'destructive'}>
            {online && (
              <span
                className="size-1.5 rounded-full bg-[var(--status-online-dot)]"
                aria-hidden="true"
              />
            )}
            {online ? '在线' : '离线'}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 px-4 sm:px-5">
        {variant === 'ring' ? (
          <div
            className={cn(
              'grid gap-2 py-1',
              showTraffic ? 'grid-cols-4' : 'grid-cols-3'
            )}
          >
            <RingGauge value={cpu} label="CPU" minDecimals={1} />
            <RingGauge
              value={ramPercent}
              label="内存"
              sublabel={formatMB(server.ram_used)}
              tooltip={`${formatMB(server.ram_used)} / ${formatMB(server.ram_total)}`}
            />
            <RingGauge
              value={diskPercent}
              label="磁盘"
              sublabel={formatMB(server.disk_used)}
              tooltip={`${formatMB(server.disk_used)} / ${formatMB(server.disk_total)}`}
            />
            {showTraffic && (
              <RingGauge
                value={trafficPercent}
                label="流量"
                unlimited={!limitBytes}
                sublabel={limitBytes ? formatBytes(usedBytes) : '无限'}
                tooltip={
                  limitBytes
                    ? `${formatBytes(usedBytes)} / ${formatBytes(limitBytes)}`
                    : `已用 ${formatBytes(usedBytes)} / 无限`
                }
              />
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <MetricBar label="CPU" percent={cpu} value={`${cpu.toFixed(1)}%`} />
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
            {showTraffic && (
              <MetricBar
                label="流量"
                detail={
                  limitBytes
                    ? `${formatBytes(usedBytes)} / ${formatBytes(limitBytes)}`
                    : formatBytes(usedBytes)
                }
                percent={trafficPercent}
                value={limitBytes ? formatTrafficPercent(trafficPercent) : '无限'}
              />
            )}
          </div>
        )}

        {showThreeNet && (
          <ThreeNetPanel
            server={server}
            netNames={netNames}
            style={pingStyle}
            latencyWindow={latencyWindow}
          />
        )}

        <Separator />

        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">下行</span>
            <span className="font-medium tabular-nums">
              {online ? (
                formatSpeed(server.net_in_speed)
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">上行</span>
            <span className="font-medium tabular-nums">
              {online ? (
                formatSpeed(server.net_out_speed)
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">负载</span>
            <span className="font-medium tabular-nums">
              {server.load_avg?.split(' ')[0] ?? '-'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">运行</span>
            <span className="font-medium tabular-nums">
              {online
                ? formatUptime(server.boot_time, now)
                : server.last_updated
                  ? formatUptime(server.boot_time, server.last_updated)
                  : '—'}
            </span>
          </div>
        </div>

        {(showBilling || (showValue && remainingValue > 0)) && (
          <div className="space-y-1 text-[11px]">
            {showBilling && (
              <div className="flex items-center justify-between gap-2">
                {hasPrice && (
                  <span className="text-muted-foreground tabular-nums">
                    {priceText}
                  </span>
                )}
                {hasExpire && (
                  <span
                    className={cn(
                      'font-medium tabular-nums',
                      !hasPrice && 'ml-auto',
                      EXPIRY_TONE[expiry.tone]
                    )}
                  >
                    {expiry.text}
                  </span>
                )}
              </div>
            )}
            {showValue && remainingValue > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">剩余价值</span>
                <span className="font-medium tabular-nums">
                  {formatCNY(remainingValue)}
                </span>
              </div>
            )}
          </div>
        )}

        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {tags.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-[10px]">
                {tag}
              </Badge>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <OsIcon os={server.os} />
          <span className="truncate">
            {server.os || '-'}
            {server.cpu_cores ? ` · ${server.cpu_cores} 核` : ''}
          </span>
        </div>
      </CardContent>
    </Card>
    </Link>
  )
}

export const ServerCard = React.memo(ServerCardBase)
