import * as React from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  XAxis,
  YAxis,
} from 'recharts'

import { Button } from '@/components/ui/button'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { NetNames } from '@/hooks/use-app'
import { formatSpeed } from '@/lib/format'
import type { HistoryPoint } from '@/lib/types'

type MetricKey = 'cpu' | 'ram' | 'network' | 'load' | 'latency' | 'loss'

const ALL_METRICS: { key: MetricKey; label: string; threeNet?: boolean }[] = [
  { key: 'cpu', label: 'CPU' },
  { key: 'ram', label: '内存' },
  { key: 'network', label: '网络' },
  { key: 'load', label: '负载' },
  { key: 'latency', label: '三网延迟', threeNet: true },
  { key: 'loss', label: '丢包', threeNet: true },
]

export const RANGES = [
  { label: '10分', hours: 0.167 },
  { label: '30分', hours: 0.5 },
  { label: '1小时', hours: 1 },
  { label: '6小时', hours: 6 },
  { label: '24小时', hours: 24 },
  { label: '7天', hours: 168 },
]

const DEFAULT_NET_NAMES: NetNames = {
  ct: '电信',
  cu: '联通',
  cm: '移动',
  bd: 'BGP',
}

type NetKey = 'ct' | 'cu' | 'cm' | 'bd'
const NETS: NetKey[] = ['ct', 'cu', 'cm', 'bd']
const LOSS_KEY: Record<NetKey, 'lct' | 'lcu' | 'lcm' | 'lbd'> = {
  ct: 'lct',
  cu: 'lcu',
  cm: 'lcm',
  bd: 'lbd',
}

function netColor(key: NetKey): string {
  return key === 'ct'
    ? 'var(--network-ct)'
    : key === 'cu'
      ? 'var(--network-cu)'
      : key === 'cm'
        ? 'var(--network-cm)'
        : 'var(--network-bgp)'
}

function timeLabel(ts: number, hours: number): string {
  const d = new Date(ts)
  if (hours < 1) {
    return d.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  }
  if (hours <= 24) {
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

function formatPeakTime(ts: number, sameDay: boolean): string {
  const d = new Date(ts)
  if (sameDay) {
    return d.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  }
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

const finiteOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

function formatAxis(v: number, suffix = ''): string {
  if (!Number.isFinite(v)) return ''
  let text: string
  if (Math.abs(v) >= 100) text = v.toFixed(0)
  else if (Math.abs(v) < 1) text = String(Number(v.toFixed(2)))
  else if (Math.abs(v) < 10) text = String(Number(v.toFixed(1)))
  else text = v.toFixed(0)
  return `${text}${suffix}`
}

function formatSpeedAxis(v: number): string {
  const abs = Math.abs(v)
  if (abs < 1024) return `${Math.round(v)}B/s`
  const units = ['K/s', 'M/s', 'G/s', 'T/s']
  const i = Math.max(
    0,
    Math.min(Math.floor(Math.log(abs) / Math.log(1024)) - 1, units.length - 1)
  )
  const value = v / Math.pow(1024, i + 1)
  return `${value.toFixed(Math.abs(value) < 10 ? 1 : 0)}${units[i] ?? 'K/s'}`
}

interface ChartRow {
  t: number
  cpu: number | null
  ram: number | null
  load: number | null
  netIn: number | null
  netOut: number | null
  ct: number | null
  cu: number | null
  cm: number | null
  bd: number | null
  lct: number | null
  lcu: number | null
  lcm: number | null
  lbd: number | null
}

function makeGapRow(t: number): ChartRow {
  return {
    t,
    cpu: null,
    ram: null,
    load: null,
    netIn: null,
    netOut: null,
    ct: null,
    cu: null,
    cm: null,
    bd: null,
    lct: null,
    lcu: null,
    lcm: null,
    lbd: null,
  }
}

// 超过 maxPoints 时按桶保留当前指标的最小/最大极值行，同时完整保留 null 断线断点，
// 确保 7 天长范围既流畅又不会吞掉尖刺或真实断线
function metricScalar(row: ChartRow, metric: MetricKey): number | null {
  switch (metric) {
    case 'cpu':
      return row.cpu
    case 'ram':
      return row.ram
    case 'load':
      return row.load
    case 'network': {
      if (row.netIn === null && row.netOut === null) return null
      return Math.max(row.netIn ?? -Infinity, row.netOut ?? -Infinity)
    }
    case 'latency': {
      const vals = [row.ct, row.cu, row.cm, row.bd].filter(
        (v): v is number => v !== null
      )
      return vals.length ? Math.max(...vals) : null
    }
    case 'loss': {
      const vals = [row.lct, row.lcu, row.lcm, row.lbd].filter(
        (v): v is number => v !== null
      )
      return vals.length ? Math.max(...vals) : null
    }
  }
}

function isGapRow(row: ChartRow): boolean {
  return (
    row.cpu === null &&
    row.ram === null &&
    row.load === null &&
    row.netIn === null &&
    row.netOut === null &&
    row.ct === null &&
    row.cu === null &&
    row.cm === null &&
    row.bd === null &&
    row.lct === null &&
    row.lcu === null &&
    row.lcm === null &&
    row.lbd === null
  )
}

function downsampleRows(
  rows: ChartRow[],
  metric: MetricKey,
  maxPoints = 600
): ChartRow[] {
  if (rows.length <= maxPoints) return rows

  // 按 gap 断点分段降采样，避免把断线空档合并进同一桶
  const segments: ChartRow[][] = []
  let current: ChartRow[] = []
  for (const row of rows) {
    if (isGapRow(row)) {
      if (current.length > 0) {
        segments.push(current)
        current = []
      }
      segments.push([row])
    } else {
      current.push(row)
    }
  }
  if (current.length > 0) segments.push(current)

  const totalReal = segments.reduce(
    (acc, seg) => (seg.length === 1 && seg[0] && isGapRow(seg[0]) ? acc : acc + seg.length),
    0
  )
  const out: ChartRow[] = []

  for (const seg of segments) {
    if (seg.length === 1 && seg[0] && isGapRow(seg[0])) {
      out.push(seg[0])
      continue
    }
    const budget = Math.max(
      4,
      Math.round((seg.length / Math.max(1, totalReal)) * maxPoints)
    )
    if (seg.length <= budget) {
      out.push(...seg)
      continue
    }
    const bucketSize = Math.ceil(seg.length / Math.max(1, Math.floor(budget / 2)))
    for (let i = 0; i < seg.length; i += bucketSize) {
      const end = Math.min(i + bucketSize, seg.length)
      let minIdx = i
      let maxIdx = i
      let minVal = Infinity
      let maxVal = -Infinity
      for (let j = i; j < end; j += 1) {
        const row = seg[j]
        if (!row) continue
        const v = metricScalar(row, metric)
        if (v === null) continue
        if (v < minVal) {
          minVal = v
          minIdx = j
        }
        if (v > maxVal) {
          maxVal = v
          maxIdx = j
        }
      }
      const indices =
        minVal === Infinity
          ? [i, end - 1]
          : minIdx === maxIdx
            ? [minIdx]
            : minIdx < maxIdx
              ? [minIdx, maxIdx]
              : [maxIdx, minIdx]
      const uniqueIndices = Array.from(new Set(indices))
      for (const idx of uniqueIndices) {
        const row = seg[idx]
        if (row) out.push(row)
      }
    }
  }
  return out
}

// 在异常长的采样空档插入 null 断点，避免图表用直线掩盖断线
function insertGapBreaks(rows: ChartRow[]): ChartRow[] {
  if (rows.length < 3) return rows
  const gaps: number[] = []
  for (let i = 1; i < rows.length; i += 1) {
    const prev = rows[i - 1]
    const curr = rows[i]
    if (prev && curr && curr.t > prev.t) {
      gaps.push(curr.t - prev.t)
    }
  }
  if (gaps.length === 0) return rows
  gaps.sort((a, b) => a - b)
  const med = gaps[Math.floor(gaps.length / 2)] ?? 0
  const threshold = Math.max(med * 3.5, 180_000)

  const out: ChartRow[] = []
  for (let i = 0; i < rows.length; i += 1) {
    const curr = rows[i]
    if (!curr) continue
    const prev = rows[i - 1]
    if (prev && curr.t - prev.t > threshold) {
      out.push(makeGapRow(prev.t + 1))
    }
    out.push(curr)
  }
  return out
}

interface PeakEntry {
  t: number
  v: number
  tag?: string
}

function pushTopN(top: PeakEntry[], entry: PeakEntry, limit = 5) {
  top.push(entry)
  top.sort((a, b) => b.v - a.v)
  if (top.length > limit) top.pop()
}

function HistoryChartBase({
  history,
  hours,
  onHoursChange,
  loading,
  error,
  onRetry,
  netNames = DEFAULT_NET_NAMES,
  authorized = true,
  showThreeNet = true,
}: {
  history: HistoryPoint[]
  hours: number
  onHoursChange: (hours: number) => void
  loading: boolean
  error?: string | null
  onRetry?: () => void
  netNames?: NetNames
  authorized?: boolean
  showThreeNet?: boolean
}) {
  const metrics = React.useMemo(
    () => (showThreeNet ? ALL_METRICS : ALL_METRICS.filter((m) => !m.threeNet)),
    [showThreeNet]
  )
  const [selectedMetric, setMetric] = React.useState<MetricKey>('cpu')
  const metric: MetricKey =
    !showThreeNet && (selectedMetric === 'latency' || selectedMetric === 'loss')
      ? 'cpu'
      : selectedMetric

  // 未登录时服务端不允许查 >24h 历史
  const ranges = authorized ? RANGES : RANGES.filter((r) => r.hours <= 24)
  React.useEffect(() => {
    if (!authorized && hours > 24) onHoursChange(24)
  }, [authorized, hours, onHoursChange])

  // 原始有序数据（用于精确统计，缺测保留 null，不伪装成 0）
  const rawData = React.useMemo<ChartRow[]>(() => {
    return [...history]
      .filter((row) => Number.isFinite(row.timestamp))
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((row) => {
        const loadRaw = row.load_avg
          ? parseFloat(row.load_avg.split(' ')[0] ?? '')
          : NaN
        const ram =
          typeof row.ram_total === 'number' &&
          row.ram_total > 0 &&
          typeof row.ram_used === 'number' &&
          Number.isFinite(row.ram_used)
            ? Math.min(100, Math.max(0, (row.ram_used / row.ram_total) * 100))
            : null
        return {
          t: row.timestamp,
          cpu: finiteOrNull(row.cpu),
          ram,
          load: Number.isFinite(loadRaw) ? loadRaw : null,
          netIn: finiteOrNull(row.net_in_speed),
          netOut: finiteOrNull(row.net_out_speed),
          ct: finiteOrNull(row.ping_ct),
          cu: finiteOrNull(row.ping_cu),
          cm: finiteOrNull(row.ping_cm),
          bd: finiteOrNull(row.ping_bd),
          lct: finiteOrNull(row.loss_ct),
          lcu: finiteOrNull(row.loss_cu),
          lcm: finiteOrNull(row.loss_cm),
          lbd: finiteOrNull(row.loss_bd),
        }
      })
  }, [history])

  // 先在原始均匀样本上插入断线断点，再按当前指标分段做极值保留降采样
  const gappedData = React.useMemo(() => insertGapBreaks(rawData), [rawData])
  const plotData = React.useMemo(
    () => downsampleRows(gappedData, metric, 600),
    [gappedData, metric]
  )

  const isNetwork = metric === 'network'
  const isLatency = metric === 'latency'
  const isLoss = metric === 'loss'
  const isMulti = isLatency || isLoss

  const presentKeys = React.useMemo(() => {
    if (isLoss) {
      return NETS.map((n) => LOSS_KEY[n]).filter((k) =>
        rawData.some((d) => d[k] !== null)
      )
    }
    if (isLatency) {
      return NETS.filter((k) => rawData.some((d) => d[k] !== null))
    }
    return []
  }, [rawData, isLatency, isLoss])

  const config: ChartConfig = isNetwork
    ? {
        netIn: { label: '下行', color: 'var(--network-ct)' },
        netOut: { label: '上行', color: 'var(--network-cu)' },
      }
    : isMulti
      ? Object.fromEntries(
          presentKeys.map((k) => {
            const net = (
              isLoss
                ? (Object.entries(LOSS_KEY).find(([, v]) => v === k)?.[0] ?? 'ct')
                : k
            ) as NetKey
            return [
              k,
              {
                label: netNames[net],
                color: netColor(net),
              },
            ]
          })
        )
      : {
          [metric]: {
            label: metrics.find((m) => m.key === metric)?.label ?? metric,
            color: 'var(--chart-1)',
          },
        }

  const hasSeries = React.useMemo(() => {
    if (isMulti) return presentKeys.length > 0
    if (isNetwork) {
      return rawData.some((d) => d.netIn !== null || d.netOut !== null)
    }
    return rawData.some((d) => d[metric] !== null)
  }, [isMulti, presentKeys.length, isNetwork, rawData, metric])

  // 单次扫描统计：网络区分上下行，三网按线路分别统计均值与峰值
  const stats = React.useMemo(() => {
    const peaks: PeakEntry[] = []
    let max = 0
    let sum = 0
    let count = 0

    let netInMax = 0
    let netInSum = 0
    let netInCount = 0
    let netOutMax = 0
    let netOutSum = 0
    let netOutCount = 0

    const lineStats: Record<NetKey, { sum: number; count: number; max: number }> = {
      ct: { sum: 0, count: 0, max: 0 },
      cu: { sum: 0, count: 0, max: 0 },
      cm: { sum: 0, count: 0, max: 0 },
      bd: { sum: 0, count: 0, max: 0 },
    }

    for (const row of rawData) {
      if (metric === 'cpu' || metric === 'ram' || metric === 'load') {
        const v = row[metric]
        if (v !== null) {
          if (count === 0 || v > max) max = v
          sum += v
          count += 1
          pushTopN(peaks, { t: row.t, v })
        }
      } else if (metric === 'network') {
        if (row.netIn !== null) {
          if (netInCount === 0 || row.netIn > netInMax) netInMax = row.netIn
          netInSum += row.netIn
          netInCount += 1
          pushTopN(peaks, { t: row.t, v: row.netIn, tag: '下行' })
        }
        if (row.netOut !== null) {
          if (netOutCount === 0 || row.netOut > netOutMax) netOutMax = row.netOut
          netOutSum += row.netOut
          netOutCount += 1
          pushTopN(peaks, { t: row.t, v: row.netOut, tag: '上行' })
        }
      } else if (metric === 'latency' || metric === 'loss') {
        for (const net of NETS) {
          const v = metric === 'latency' ? row[net] : row[LOSS_KEY[net]]
          if (v !== null) {
            const st = lineStats[net]
            if (st.count === 0 || v > st.max) st.max = v
            st.sum += v
            st.count += 1
            pushTopN(peaks, { t: row.t, v, tag: netNames[net] })
          }
        }
      }
    }

    const peakMax = peaks[0]?.v ?? 0
    const perLine = NETS.map((net) => {
      const st = lineStats[net]
      return {
        key: net,
        label: netNames[net],
        color: netColor(net),
        count: st.count,
        avg: st.count > 0 ? st.sum / st.count : 0,
        max: st.max,
      }
    }).filter((item) => item.count > 0)

    return {
      peaks,
      peakMax,
      max,
      avg: count > 0 ? sum / count : 0,
      maxPoint: peaks[0],
      netInMax,
      netInAvg: netInCount > 0 ? netInSum / netInCount : 0,
      netOutMax,
      netOutAvg: netOutCount > 0 ? netOutSum / netOutCount : 0,
      perLine,
    }
  }, [rawData, metric, netNames])

  const fmtPeak = (v: number) =>
    isNetwork
      ? formatSpeed(v)
      : isLatency
        ? `${v.toFixed(1)} ms`
        : isLoss
          ? `${v.toFixed(1)}%`
          : metric === 'cpu' || metric === 'ram'
            ? `${v.toFixed(1)}%`
            : v.toFixed(2)

  const allPeaksSameDay = React.useMemo(() => {
    if (stats.peaks.length === 0) return true
    const first = new Date(stats.peaks[0]?.t ?? 0).toDateString()
    return stats.peaks.every((p) => new Date(p.t).toDateString() === first)
  }, [stats.peaks])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Tabs value={metric} onValueChange={(v) => setMetric(v as MetricKey)}>
          <TabsList className="h-auto flex-wrap">
            {metrics.map((m) => (
              <TabsTrigger key={m.key} value={m.key}>
                {m.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Tabs
          value={String(hours)}
          onValueChange={(v) => onHoursChange(Number(v))}
        >
          <TabsList className="h-auto flex-wrap">
            {ranges.map((r) => (
              <TabsTrigger key={r.hours} value={String(r.hours)}>
                {r.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {/* 历史画布强制不透明纯底，避免壁纸穿透干扰曲线可读性 */}
      <div className="h-64 w-full rounded-lg bg-card p-2">
        {loading ? (
          <Skeleton className="h-full w-full" />
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <span>历史数据加载失败（{error}）</span>
            {onRetry && (
              <Button variant="outline" size="sm" onClick={onRetry}>
                重新加载
              </Button>
            )}
          </div>
        ) : rawData.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            暂无历史数据
          </div>
        ) : !hasSeries ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            当前指标暂无采样数据
          </div>
        ) : (
          <ChartContainer config={config} className="aspect-auto h-full w-full">
            <AreaChart
              data={plotData}
              margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="t"
                type="number"
                domain={['dataMin', 'dataMax']}
                tickFormatter={(v: number) => timeLabel(v, hours)}
                tickLine={false}
                axisLine={false}
                minTickGap={40}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={64}
                tickMargin={6}
                domain={
                  isLatency
                    ? ['auto', 'auto']
                    : isLoss
                      ? [0, 'auto']
                      : undefined
                }
                tickFormatter={(v: number) =>
                  isNetwork
                    ? formatSpeedAxis(v)
                    : isLatency
                      ? `${Math.round(v)}ms`
                      : isLoss
                        ? `${Math.round(v)}%`
                        : metric === 'cpu' || metric === 'ram'
                          ? formatAxis(v, '%')
                          : formatAxis(v)
                }
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    indicator="line"
                    labelFormatter={(v) =>
                      new Date(Number(v)).toLocaleString('zh-CN')
                    }
                    formatter={(value) =>
                      isNetwork
                        ? formatSpeed(Number(value))
                        : isLatency
                          ? `${Number(value).toFixed(1)} ms`
                          : isLoss
                            ? `${Number(value).toFixed(1)}%`
                            : `${Number(value).toFixed(metric === 'load' ? 2 : 1)}${metric === 'cpu' || metric === 'ram' ? '%' : ''}`
                    }
                  />
                }
              />
              {isNetwork ? (
                <>
                  <Area
                    type="monotone"
                    dataKey="netIn"
                    stroke="var(--color-netIn)"
                    fill="var(--color-netIn)"
                    fillOpacity={0.18}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="netOut"
                    stroke="var(--color-netOut)"
                    fill="var(--color-netOut)"
                    fillOpacity={0.18}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                </>
              ) : isMulti ? (
                <>
                  {presentKeys.map((key) => (
                    <Area
                      key={key}
                      type="monotone"
                      dataKey={key}
                      stroke={`var(--color-${key})`}
                      fill="transparent"
                      fillOpacity={0}
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  ))}
                </>
              ) : (
                <Area
                  type="monotone"
                  dataKey={metric}
                  stroke={`var(--color-${metric})`}
                  fill={`var(--color-${metric})`}
                  fillOpacity={0.2}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              )}
              {!isNetwork && !isMulti && stats.maxPoint && (
                <ReferenceDot
                  x={stats.maxPoint.t}
                  y={stats.maxPoint.v}
                  r={3.5}
                  fill="var(--chart-5)"
                  stroke="var(--background)"
                  strokeWidth={2}
                />
              )}
              {(isNetwork || isMulti) && (
                <ChartLegend content={<ChartLegendContent />} />
              )}
            </AreaChart>
          </ChartContainer>
        )}
      </div>

      {!loading && !error && rawData.length > 0 && hasSeries && (
        <div className="space-y-3 border-t pt-3">
          {isNetwork ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>双向峰值 Top {stats.peaks.length}</span>
              <span className="tabular-nums">
                下行 最大 {formatSpeed(stats.netInMax)} / 均{' '}
                {formatSpeed(stats.netInAvg)} · 上行 最大{' '}
                {formatSpeed(stats.netOutMax)} / 均 {formatSpeed(stats.netOutAvg)}
              </span>
            </div>
          ) : isMulti ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {stats.perLine.map((line) => (
                  <div
                    key={line.key}
                    className="rounded-md bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="inline-block size-2 rounded-full"
                        style={{ backgroundColor: line.color }}
                        aria-hidden="true"
                      />
                      <span>{line.label}</span>
                    </div>
                    <div className="mt-0.5 font-medium tabular-nums">
                      均 {fmtPeak(line.avg)} · 峰 {fmtPeak(line.max)}
                    </div>
                  </div>
                ))}
              </div>
              <div className="text-xs text-muted-foreground">
                全线路峰值 Top {stats.peaks.length}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>峰值 Top {stats.peaks.length}</span>
              <span className="tabular-nums">
                最大 {fmtPeak(stats.max)} · 平均 {fmtPeak(stats.avg)}
              </span>
            </div>
          )}

          {stats.peaks.length > 0 && (
            <div className="space-y-1.5">
              {stats.peaks.map((p, idx) => {
                const ratio =
                  stats.peakMax > 0
                    ? Math.max(4, Math.min(100, (p.v / stats.peakMax) * 100))
                    : 0
                return (
                  <div
                    key={`${p.t}-${p.tag ?? ''}-${idx}`}
                    className="grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs sm:text-sm"
                  >
                    <span className="w-20 text-muted-foreground tabular-nums sm:w-32">
                      {formatPeakTime(p.t, allPeaksSameDay)}
                    </span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary/70"
                        style={{ width: `${ratio}%` }}
                      />
                    </div>
                    <span className="text-right font-medium tabular-nums">
                      {fmtPeak(p.v)}
                      {p.tag ? (
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          {p.tag}
                        </span>
                      ) : null}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export const HistoryChart = React.memo(HistoryChartBase)
