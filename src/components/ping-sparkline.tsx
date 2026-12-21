import * as React from 'react'

import { ALL_CARRIER_KEYS, CARRIER_COLORS } from '@/lib/three-net'
import type { PingPoint } from '@/lib/types'

function medianInterval(points: PingPoint[]): number {
  if (points.length < 2) return 0
  const gaps: number[] = []
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]
    const curr = points[i]
    if (prev && curr && curr.ts > prev.ts) {
      gaps.push(curr.ts - prev.ts)
    }
  }
  if (gaps.length === 0) return 0
  gaps.sort((a, b) => a - b)
  const mid = Math.floor(gaps.length / 2)
  if (gaps.length % 2 === 1) return gaps[mid] ?? 0
  return ((gaps[mid - 1] ?? 0) + (gaps[mid] ?? 0)) / 2
}

function PingSparklineBase({ points }: { points?: PingPoint[] }) {
  const data = (points || [])
    .filter((p) => p && typeof p.ts === 'number' && Number.isFinite(p.ts))
    .sort((a, b) => a.ts - b.ts)
  if (data.length < 2) return null

  let min = Infinity
  let max = -Infinity
  for (const p of data) {
    for (const key of ALL_CARRIER_KEYS) {
      const v = p[key]
      if (typeof v === 'number' && Number.isFinite(v)) {
        if (v < min) min = v
        if (v > max) max = v
      }
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null

  const firstTs = data[0]?.ts ?? 0
  const lastTs = data[data.length - 1]?.ts ?? firstTs
  const timeSpan = lastTs - firstTs
  const medGap = medianInterval(data)
  const breakThreshold = medGap > 0 ? Math.max(medGap * 3.5, 180_000) : Infinity

  const span = max - min || 1
  const w = 100
  const h = 28
  const posX = (p: PingPoint, i: number) =>
    timeSpan > 0 ? ((p.ts - firstTs) / timeSpan) * w : (i / (data.length - 1)) * w
  const posY = (v: number) => h - 3 - ((v - min) / span) * (h - 6)

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className="h-7 w-full"
      role="img"
      aria-label="线路延迟走势"
    >
      {ALL_CARRIER_KEYS.map((key) => {
        const color = CARRIER_COLORS[key]
        const paths: string[] = []
        let d = ''
        let prevTs: number | null = null
        data.forEach((p, i) => {
          const v = p[key]
          const isGap = prevTs !== null && p.ts - prevTs > breakThreshold
          if (typeof v === 'number' && Number.isFinite(v)) {
            if (isGap && d) {
              paths.push(d)
              d = ''
            }
            d += `${d ? 'L' : 'M'}${posX(p, i).toFixed(1)},${posY(v).toFixed(1)}`
            prevTs = p.ts
          } else if (d) {
            paths.push(d)
            d = ''
            prevTs = null
          }
        })
        if (d) paths.push(d)
        return paths.map((dd, idx) => (
          <path
            key={`${key}-${idx}`}
            d={dd}
            fill="none"
            stroke={color}
            strokeWidth={1.6}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))
      })}
    </svg>
  )
}

export const PingSparkline = React.memo(PingSparklineBase)
