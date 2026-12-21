import * as React from 'react'
import { createPortal } from 'react-dom'

import { PING_NET_COLORS, PingSparkline } from '@/components/ping-sparkline'
import type { PingStyle } from '@/lib/preferences'
import {
  buildServerCarriers,
  formatBucketTime,
  latencyLevel,
  lossLevel,
  type CarrierBucket,
  type HealthLevel,
} from '@/lib/three-net'
import type { Server } from '@/lib/types'
import { cn } from '@/lib/utils'

const LEVEL_BG: Record<HealthLevel, string> = {
  empty: 'var(--border)',
  excellent: 'var(--ping-good)',
  good: 'var(--ping-low)',
  warn: 'var(--ping-warn)',
  bad: 'var(--ping-bad)',
}

const LEVEL_TEXT: Record<Exclude<HealthLevel, 'empty'>, string> = {
  excellent: 'text-[var(--ping-good)]',
  good: 'text-[var(--ping-low)]',
  warn: 'text-[var(--ping-warn)]',
  bad: 'text-[var(--ping-bad)]',
}

interface TooltipState {
  text: string
  x: number
  y: number
  below: boolean
}

function buildBucketTooltip(label: string, bucket: CarrierBucket): string {
  const parts = [label]
  const time = formatBucketTime(bucket.ts)
  if (time) parts.push(time)
  if (bucket.ping === null && bucket.loss === null) {
    parts.push('无样本')
  } else {
    if (bucket.ping !== null) {
      parts.push(`${Math.round(bucket.ping)} ms`)
    }
    if (bucket.loss !== null) {
      const lossText =
        bucket.loss % 1 === 0 ? String(bucket.loss) : bucket.loss.toFixed(1)
      parts.push(`丢包 ${lossText}%`)
    }
  }
  return parts.join(' · ')
}

function ThreeNetPanelBase({
  server,
  netNames,
  style = 'strip',
  latencyWindow,
}: {
  server: Server
  netNames: { ct: string; cu: string; cm: string; bd: string }
  style?: PingStyle
  latencyWindow?: { points: number; hours: number }
}) {
  const [tooltip, setTooltip] = React.useState<TooltipState | null>(null)

  React.useEffect(() => {
    if (!tooltip) return
    const hide = () => setTooltip(null)
    window.addEventListener('scroll', hide, { passive: true, capture: true })
    return () => {
      window.removeEventListener('scroll', hide, { capture: true })
    }
  }, [tooltip])

  const carriers = React.useMemo(
    () =>
      buildServerCarriers(server, netNames, {
        bucketCount: latencyWindow?.points ?? 20,
        windowHours: latencyWindow?.hours ?? 2,
      }),
    [server, netNames, latencyWindow?.points, latencyWindow?.hours]
  )

  const hasAnyData =
    (server.ping && server.ping.length > 0) ||
    (server.loss && server.loss.length > 0) ||
    carriers.some((c) => c.ping.kind === 'ok' || c.loss !== null)

  if (carriers.length === 0 || !hasAnyData) return null

  const showBucketTip = (
    el: HTMLElement,
    label: string,
    bucket: CarrierBucket
  ) => {
    if (bucket.ts <= 0 && bucket.level === 'empty') return
    const rect = el.getBoundingClientRect()
    const x = Math.max(96, Math.min(window.innerWidth - 96, rect.left + rect.width / 2))
    const below = rect.top < 44
    const y = below ? rect.bottom + 8 : rect.top - 8
    setTooltip({ text: buildBucketTooltip(label, bucket), x, y, below })
  }

  if (style === 'sparkline') {
    const pingWindow = server.ping || []
    return (
      <div className="space-y-2">
        <div
          className="grid gap-1"
          style={{
            gridTemplateColumns: `repeat(${carriers.length}, minmax(0, 1fr))`,
          }}
        >
          {carriers.map((c) => (
            <div
              key={c.key}
              className="rounded-md bg-[var(--surface-elevated)] px-1 py-1 text-center"
            >
              <div className="flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
                <span
                  className="inline-block size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: PING_NET_COLORS[c.key] }}
                  aria-hidden="true"
                />
                <span className="truncate">{c.label}</span>
              </div>
              <div
                className={cn(
                  'text-xs font-medium tabular-nums',
                  c.ping.kind === 'ok' && c.ping.value !== null
                    ? LEVEL_TEXT[latencyLevel(c.ping.value)]
                    : 'text-muted-foreground'
                )}
              >
                {c.ping.kind === 'ok' && c.ping.value !== null ? (
                  <>
                    {Math.round(c.ping.value)}
                    <span className="ml-0.5 text-[10px] font-normal opacity-80">
                      ms
                    </span>
                  </>
                ) : (
                  '—'
                )}
              </div>
              {c.loss !== null && c.loss > 0 && (
                <div
                  className={cn(
                    'text-[10px] font-medium tabular-nums',
                    LEVEL_TEXT[lossLevel(c.loss)]
                  )}
                >
                  {c.loss}%
                </div>
              )}
            </div>
          ))}
        </div>
        {pingWindow.length > 1 && (
          <div className="h-7">
            <PingSparkline points={pingWindow} />
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <div
        className={cn(
          'grid gap-1.5',
          carriers.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
        )}
      >
        {carriers.map((c) => {
          const pingCls =
            c.ping.kind === 'ok' && c.ping.value !== null
              ? LEVEL_TEXT[latencyLevel(c.ping.value)]
              : 'text-muted-foreground'
          const lossCls =
            c.loss === null
              ? ''
              : c.loss === 0
                ? 'text-muted-foreground/80'
                : LEVEL_TEXT[lossLevel(c.loss)]

          return (
            <div
              key={c.key}
              className="rounded-lg bg-[var(--surface-elevated)] px-2.5 py-1.5"
              onMouseLeave={() => setTooltip(null)}
            >
              <div className="mb-1.5 flex items-baseline justify-between gap-1 text-[11px]">
                <span className="truncate font-medium text-muted-foreground">
                  {c.label}
                </span>
                <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
                  <span className={cn('font-semibold', pingCls)}>
                    {c.ping.kind === 'ok' && c.ping.value !== null
                      ? `${Math.round(c.ping.value)}ms`
                      : '—'}
                  </span>
                  {c.loss !== null && (
                    <span className={cn('text-[10px] font-medium', lossCls)}>
                      {c.loss % 1 === 0 ? c.loss : c.loss.toFixed(1)}%
                    </span>
                  )}
                </span>
              </div>

              <div
                className="flex h-3.5 items-end gap-[2px]"
                role="img"
                aria-label={`${c.label} 近期延迟与丢包状态`}
              >
                {c.buckets.map((bucket, idx) => {
                  const isEmpty = bucket.level === 'empty'
                  return (
                    <span
                      key={idx}
                      className={cn(
                        'block flex-1 rounded-full transition-opacity duration-150',
                        isEmpty
                          ? 'h-2 opacity-40'
                          : 'h-3.5 opacity-90 hover:opacity-100 hover:brightness-110'
                      )}
                      style={{ backgroundColor: LEVEL_BG[bucket.level] }}
                      onMouseEnter={(e) =>
                        showBucketTip(e.currentTarget, c.label, bucket)
                      }
                      onMouseLeave={() => setTooltip(null)}
                    />
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      {tooltip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-50 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md tabular-nums"
            style={{
              left: `${tooltip.x}px`,
              top: `${tooltip.y}px`,
              transform: tooltip.below
                ? 'translate(-50%, 0)'
                : 'translate(-50%, -100%)',
            }}
          >
            {tooltip.text}
          </div>,
          document.body
        )}
    </>
  )
}

export const ThreeNetPanel = React.memo(ThreeNetPanelBase)
