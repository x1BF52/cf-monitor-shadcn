import * as React from 'react'
import {
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  PauseCircle,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react'

import { NumberTicker } from '@/components/number-ticker'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { ConnectionState } from '@/hooks/use-servers'
import { formatCNY } from '@/lib/finance'
import { formatBytes, formatSpeed } from '@/lib/format'
import { cn } from '@/lib/utils'

function Item({
  label,
  children,
  className,
}: {
  label: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 items-baseline gap-2', className)}>
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="min-w-0 text-sm font-semibold tabular-nums">
        {children}
      </div>
    </div>
  )
}

const GRID = 'grid grid-cols-2 gap-x-4 gap-y-2.5 px-4 py-3 lg:grid-cols-3'

export function SummaryBar({
  total,
  online,
  speedIn,
  speedOut,
  netRx,
  netTx,
  avgCpu,
  totalValueCNY,
  remainingValueCNY,
  showValue = true,
  connection,
  onReconnect,
  onFilterOffline,
  loading,
}: {
  total: number
  online: number
  speedIn: number
  speedOut: number
  netRx: number
  netTx: number
  avgCpu: number
  totalValueCNY?: number
  remainingValueCNY?: number
  showValue?: boolean
  connection: ConnectionState
  onReconnect?: () => void
  onFilterOffline?: () => void
  loading?: boolean
}) {
  const [mobileExpanded, setMobileExpanded] = React.useState(false)

  if (loading) {
    return (
      <Card className="gap-0 py-0">
        <CardContent className={GRID}>
          {Array.from({ length: showValue ? 6 : 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="h-3 w-10" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </CardContent>
      </Card>
    )
  }

  const offline = Math.max(0, total - online)
  const conn = {
    connected: {
      icon: Wifi,
      cls: 'text-[var(--status-online-dot)]',
      text: '已连接',
    },
    connecting: {
      icon: LoaderCircle,
      cls: 'text-warning animate-spin motion-reduce:animate-none',
      text: '连接中…',
    },
    paused: {
      icon: PauseCircle,
      cls: 'text-warning',
      text: '已暂停',
    },
    disconnected: {
      icon: WifiOff,
      cls: 'text-destructive',
      text: '已断开',
    },
  }[connection]

  const canReconnect =
    (connection === 'paused' || connection === 'disconnected') && !!onReconnect

  return (
    <Card className="gap-0 py-0">
      <CardContent className={GRID}>
        <Item label="在线" className="col-span-2 sm:col-span-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              <NumberTicker value={online} />
              <span className="text-muted-foreground"> / {total}</span>
            </span>
            <span
              className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground"
              aria-live="polite"
            >
              <conn.icon className={cn('size-3.5', conn.cls)} />
              {conn.text}
            </span>
            {offline > 0 &&
              (onFilterOffline ? (
                <button
                  type="button"
                  onClick={onFilterOffline}
                  className="inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
                  title="仅查看离线节点"
                >
                  {offline} 离线
                </button>
              ) : (
                <span className="text-xs font-medium text-destructive">
                  · {offline} 离线
                </span>
              ))}
            {canReconnect && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onReconnect}
                className="h-6 px-1.5 text-xs text-primary"
              >
                <RefreshCw className="size-3" />
                重连
              </Button>
            )}
          </div>
        </Item>

        <Item label="平均 CPU">{avgCpu.toFixed(1)}%</Item>

        <div className="flex items-center justify-end sm:hidden">
          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            aria-expanded={mobileExpanded}
          >
            {mobileExpanded ? '收起统计' : '更多统计'}
            {mobileExpanded ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
          </button>
        </div>

        <Item label="实时速率" className="col-span-2 lg:col-span-1">
          <span>↓ {formatSpeed(speedIn)}</span>
          <span className="ml-2 text-muted-foreground">
            ↑ {formatSpeed(speedOut)}
          </span>
        </Item>

        <Item
          label="累计流量"
          className={cn(
            'col-span-2 lg:col-span-1',
            !mobileExpanded && 'hidden sm:flex'
          )}
        >
          <span>↓ {formatBytes(netRx)}</span>
          <span className="ml-2 text-muted-foreground">
            ↑ {formatBytes(netTx)}
          </span>
        </Item>

        {showValue && (
          <>
            <Item
              label="总价值"
              className={cn(!mobileExpanded && 'hidden sm:flex')}
            >
              {formatCNY(totalValueCNY ?? 0)}
            </Item>

            <Item
              label="剩余价值"
              className={cn(!mobileExpanded && 'hidden sm:flex')}
            >
              {formatCNY(remainingValueCNY ?? 0)}
            </Item>
          </>
        )}
      </CardContent>
    </Card>
  )
}
