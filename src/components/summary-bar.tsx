import { RefreshCw } from 'lucide-react'

import { NumberTicker } from '@/components/number-ticker'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { StatusFilter } from '@/hooks/use-server-filters'
import type { ConnectionState } from '@/hooks/use-servers'
import { formatCNY } from '@/lib/finance'
import { formatBytes, formatSpeed } from '@/lib/format'
import { cn } from '@/lib/utils'

// 哪吒风格 4 格可点击概览卡（服务器总数 / 在线 / 离线 / 网络与流量）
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
  status = 'all',
  onStatusChange,
  connection,
  onReconnect,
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
  status?: StatusFilter
  onStatusChange?: (next: StatusFilter) => void
  connection: ConnectionState
  onReconnect?: () => void
  loading?: boolean
}) {
  if (loading) {
    return (
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="gap-0 py-3.5 shadow-none">
            <CardContent className="space-y-2 px-4">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-6 w-14" />
            </CardContent>
          </Card>
        ))}
      </section>
    )
  }

  const offline = Math.max(0, total - online)
  const canReconnect =
    (connection === 'paused' || connection === 'disconnected') && !!onReconnect
  const hasBillingSummary =
    showValue && ((totalValueCNY ?? 0) > 0 || (remainingValueCNY ?? 0) > 0)

  return (
    <section className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        {/* 1. 服务器总数 */}
        <Card
          role="button"
          tabIndex={0}
          onClick={() => onStatusChange?.('all')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onStatusChange?.('all')
            }
          }}
          className={cn(
            'cursor-pointer gap-0 py-3 shadow-none transition-[border-color,box-shadow] duration-150 hover:border-foreground/30',
            status === 'all' && 'border-foreground/25'
          )}
        >
          <CardContent className="flex flex-col gap-1 px-4">
            <span className="text-xs text-muted-foreground">服务器总数</span>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="size-2 shrink-0 rounded-full bg-[var(--ping-low)]"
                  aria-hidden="true"
                />
                <span className="text-lg font-semibold leading-none tabular-nums">
                  <NumberTicker value={total} />
                </span>
              </div>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                CPU {avgCpu.toFixed(1)}%
              </span>
            </div>
          </CardContent>
        </Card>

        {/* 2. 在线服务器 */}
        <Card
          role="button"
          tabIndex={0}
          onClick={() =>
            onStatusChange?.(status === 'online' ? 'all' : 'online')
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onStatusChange?.(status === 'online' ? 'all' : 'online')
            }
          }}
          className={cn(
            'cursor-pointer gap-0 py-3 shadow-none transition-[border-color,box-shadow] duration-150 hover:border-[var(--status-online-dot)]/60',
            status === 'online' &&
              'border-[var(--status-online-dot)] ring-1 ring-[var(--status-online-dot)]/40'
          )}
        >
          <CardContent className="flex flex-col gap-1 px-4">
            <span className="text-xs text-muted-foreground">在线服务器</span>
            <div className="flex items-center gap-2">
              <span
                className="size-2 shrink-0 rounded-full bg-[var(--status-online-dot)]"
                aria-hidden="true"
              />
              <span className="text-lg font-semibold leading-none tabular-nums">
                <NumberTicker value={online} />
              </span>
            </div>
          </CardContent>
        </Card>

        {/* 3. 离线服务器 */}
        <Card
          role="button"
          tabIndex={0}
          onClick={() =>
            onStatusChange?.(status === 'offline' ? 'all' : 'offline')
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onStatusChange?.(status === 'offline' ? 'all' : 'offline')
            }
          }}
          className={cn(
            'cursor-pointer gap-0 py-3 shadow-none transition-[border-color,box-shadow] duration-150 hover:border-destructive/60',
            status === 'offline' &&
              'border-destructive ring-1 ring-destructive/40'
          )}
        >
          <CardContent className="flex flex-col gap-1 px-4">
            <span className="text-xs text-muted-foreground">离线服务器</span>
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  offline > 0 ? 'bg-destructive' : 'bg-muted-foreground/35'
                )}
                aria-hidden="true"
              />
              <span className="text-lg font-semibold leading-none tabular-nums">
                <NumberTicker value={offline} />
              </span>
            </div>
          </CardContent>
        </Card>

        {/* 4. 实时网络与累计流量 */}
        <Card className="gap-0 py-3 shadow-none">
          <CardContent className="flex flex-col gap-1 px-4">
            <div className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
              <span>网络</span>
              <span className="truncate text-[10px] tabular-nums">
                ↓{formatBytes(netRx, 0)} ↑{formatBytes(netTx, 0)}
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs font-semibold tabular-nums sm:text-sm">
              <span>↓ {formatSpeed(speedIn)}</span>
              <span className="text-muted-foreground">
                ↑ {formatSpeed(speedOut)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 克制的单行资产与重连提示条（不额外套卡片） */}
      {(hasBillingSummary || canReconnect) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground tabular-nums">
          {hasBillingSummary ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span>
                总价值{' '}
                <strong className="font-medium text-foreground">
                  {formatCNY(totalValueCNY ?? 0)}
                </strong>
              </span>
              {(remainingValueCNY ?? 0) > 0 && (
                <span>
                  剩余价值{' '}
                  <strong className="font-medium text-foreground">
                    {formatCNY(remainingValueCNY ?? 0)}
                  </strong>
                </span>
              )}
            </div>
          ) : (
            <span />
          )}

          {canReconnect && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onReconnect}
              className="h-6 px-2 text-xs text-primary"
            >
              <RefreshCw className="size-3" />
              {connection === 'paused' ? '实时已暂停 · 点击恢复' : '重新连接'}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
