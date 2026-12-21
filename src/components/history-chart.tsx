import * as React from 'react'
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts'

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
import {
  ALL_CARRIER_KEYS,
  CARRIER_COLORS,
  resolveCarrierLabel,
  type CarrierKey,
  type NetNames,
} from '@/lib/three-net'
import {
  buildBinarySpeedTicks,
  downsampleMultiSeries,
  formatLossAxis,
  formatSpeedAxis,
  insertGapBreaksWithThreshold,
} from '@/lib/chart-utils'
import { formatSpeed } from '@/lib/format'
import type { HistoryPoint } from '@/lib/types'

type MetricKey = 'cpu' | 'ram' | 'network' | 'load' | 'latency' | 'loss'

const ALL_METRICS: { key: MetricKey; label: string; threeNet?: boolean }[] = [
  { key: 'cpu', label: 'CPU' },
  { key: 'ram', label: '内存' },
  { key: 'network', label: '网络' },
  { key: 'load', label: '负载' },
  { key: 'latency', label: '延迟', threeNet: true },
  { key: 'loss', label: '丢包', threeNet: true },
]

export const RANGES = [
  { label: '10分', hours: 0.167 },
  { label: '30分', hours: 0.5 },
  { label: '1时', hours: 1 },
  { label: '6时', hours: 6 },
  { label: '24时', hours: 24 },
  { label: '7天', hours: 168 },
]

const DEFAULT_NET_NAMES: NetNames = {
  ct: '电信',
  cu: '联通',
  cm: '移动',
  bd: 'BGP',
  node_1: 'Node 1',
  node_2: 'Node 2',
  node_3: 'Node 3',
  node_4: 'Node 4',
}

type NetKey = CarrierKey
type LossSeriesKey =
  | 'lct'
  | 'lcu'
  | 'lcm'
  | 'lbd'
  | 'lnode_1'
  | 'lnode_2'
  | 'lnode_3'
  | 'lnode_4'

const NETS: readonly NetKey[] = ALL_CARRIER_KEYS
const LOSS_KEY: Record<NetKey, LossSeriesKey> = {
  ct: 'lct',
  cu: 'lcu',
  cm: 'lcm',
  bd: 'lbd',
  node_1: 'lnode_1',
  node_2: 'lnode_2',
  node_3: 'lnode_3',
  node_4: 'lnode_4',
}

function netColor(key: NetKey): string {
  return CARRIER_COLORS[key]
}

function singleMetricColor(metric: MetricKey): string {
  switch (metric) {
    case 'cpu':
      return 'var(--network-ct)'
    case 'ram':
      return 'var(--network-cm)'
    case 'load':
      return 'var(--network-bgp)'
    default:
      return 'var(--network-ct)'
  }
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
  })
}

const finiteOrNull = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function formatAxis(v: number, suffix = ''): string {
  if (!Number.isFinite(v)) return ''
  let text: string
  if (Math.abs(v) >= 100) text = v.toFixed(0)
  else if (Math.abs(v) < 1) text = String(Number(v.toFixed(2)))
  else if (Math.abs(v) < 10) text = String(Number(v.toFixed(1)))
  else text = v.toFixed(0)
  return `${text}${suffix}`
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
  node_1: number | null
  node_2: number | null
  node_3: number | null
  node_4: number | null
  lct: number | null
  lcu: number | null
  lcm: number | null
  lbd: number | null
  lnode_1: number | null
  lnode_2: number | null
  lnode_3: number | null
  lnode_4: number | null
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
    node_1: null,
    node_2: null,
    node_3: null,
    node_4: null,
    lct: null,
    lcu: null,
    lcm: null,
    lbd: null,
    lnode_1: null,
    lnode_2: null,
    lnode_3: null,
    lnode_4: null,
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
    row.node_1 === null &&
    row.node_2 === null &&
    row.node_3 === null &&
    row.node_4 === null &&
    row.lct === null &&
    row.lcu === null &&
    row.lcm === null &&
    row.lbd === null &&
    row.lnode_1 === null &&
    row.lnode_2 === null &&
    row.lnode_3 === null &&
    row.lnode_4 === null
  )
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
  authorized = false,
  showThreeNet = true,
  historyFetchedAt,
  expectedIntervalMs,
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
  historyFetchedAt?: number | null
  expectedIntervalMs?: number
}) {
  const gradId = React.useId().replace(/:/g, '')
  const metrics = React.useMemo(
    () => (showThreeNet ? ALL_METRICS : ALL_METRICS.filter((m) => !m.threeNet)),
    [showThreeNet]
  )
  const [selectedMetric, setMetric] = React.useState<MetricKey>('cpu')
  const metric: MetricKey =
    !showThreeNet && (selectedMetric === 'latency' || selectedMetric === 'loss')
      ? 'cpu'
      : selectedMetric

  // 未确认登录授权时，不展示 >24h 档位
  const ranges = authorized ? RANGES : RANGES.filter((r) => r.hours <= 24)
  React.useEffect(() => {
    if (!authorized && hours > 24) onHoursChange(24)
  }, [authorized, hours, onHoursChange])

  // 原始去重有序数据（用于精确统计，缺测保留 null，不伪装成 0）
  const rawData = React.useMemo<ChartRow[]>(() => {
    const byTs = new Map<number, HistoryPoint>()
    for (const row of history) {
      if (Number.isFinite(row.timestamp)) {
        byTs.set(row.timestamp, row)
      }
    }
    return Array.from(byTs.values())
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
          node_1: finiteOrNull(row.ping_node_1),
          node_2: finiteOrNull(row.ping_node_2),
          node_3: finiteOrNull(row.ping_node_3),
          node_4: finiteOrNull(row.ping_node_4),
          lct: finiteOrNull(row.loss_ct),
          lcu: finiteOrNull(row.loss_cu),
          lcm: finiteOrNull(row.loss_cm),
          lbd: finiteOrNull(row.loss_bd),
          lnode_1: finiteOrNull(row.loss_node_1),
          lnode_2: finiteOrNull(row.loss_node_2),
          lnode_3: finiteOrNull(row.loss_node_3),
          lnode_4: finiteOrNull(row.loss_node_4),
        }
      })
  }, [history])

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

  const activeSeriesKeys = React.useMemo<(keyof ChartRow)[]>(() => {
    if (isNetwork) return ['netIn', 'netOut']
    if (isMulti) return presentKeys
    return [metric]
  }, [isNetwork, isMulti, presentKeys, metric])

  // 使用与断线记录完全一致的空档阈值插入断点，再按各可见序列独立保留极值与缺测边界
  const gappedData = React.useMemo(
    () => insertGapBreaksWithThreshold(rawData, makeGapRow, expectedIntervalMs),
    [rawData, expectedIntervalMs]
  )
  const plotData = React.useMemo(
    () => downsampleMultiSeries(gappedData, activeSeriesKeys, isGapRow, 600),
    [gappedData, activeSeriesKeys]
  )

  const hasNetIn = React.useMemo(
    () => rawData.some((d) => d.netIn !== null),
    [rawData]
  )
  const hasNetOut = React.useMemo(
    () => rawData.some((d) => d.netOut !== null),
    [rawData]
  )

  const config: ChartConfig = isNetwork
    ? {
        ...(hasNetIn
          ? { netIn: { label: '下行', color: 'var(--network-ct)' } }
          : {}),
        ...(hasNetOut
          ? { netOut: { label: '上行', color: 'var(--network-cm)' } }
          : {}),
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
                label: resolveCarrierLabel(net, netNames),
                color: netColor(net),
              },
            ]
          })
        )
      : {
          [metric]: {
            label: metrics.find((m) => m.key === metric)?.label ?? metric,
            color: singleMetricColor(metric),
          },
        }

  const hasSeries = React.useMemo(() => {
    if (isMulti) return presentKeys.length > 0
    if (isNetwork) return hasNetIn || hasNetOut
    return rawData.some((d) => d[metric] !== null)
  }, [isMulti, presentKeys.length, isNetwork, hasNetIn, hasNetOut, rawData, metric])

  // 单次扫描统计：网络区分上下行并记录有效样本数，缺失方向不伪造 0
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
    let lossMax = 0

    const lineStats: Record<NetKey, { sum: number; count: number; max: number }> = {
      ct: { sum: 0, count: 0, max: 0 },
      cu: { sum: 0, count: 0, max: 0 },
      cm: { sum: 0, count: 0, max: 0 },
      bd: { sum: 0, count: 0, max: 0 },
      node_1: { sum: 0, count: 0, max: 0 },
      node_2: { sum: 0, count: 0, max: 0 },
      node_3: { sum: 0, count: 0, max: 0 },
      node_4: { sum: 0, count: 0, max: 0 },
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
            if (metric === 'loss' && v > lossMax) lossMax = v
            pushTopN(peaks, { t: row.t, v, tag: resolveCarrierLabel(net, netNames) })
          }
        }
      }
    }

    const peakMax = peaks[0]?.v ?? 0
    const perLine = NETS.map((net) => {
      const st = lineStats[net]
      return {
        key: net,
        label: resolveCarrierLabel(net, netNames),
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
      netInCount,
      netInMax,
      netInAvg: netInCount > 0 ? netInSum / netInCount : 0,
      netOutCount,
      netOutMax,
      netOutAvg: netOutCount > 0 ? netOutSum / netOutCount : 0,
      lossMax,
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

  const speedTicks = React.useMemo(
    () =>
      isNetwork
        ? buildBinarySpeedTicks(Math.max(stats.netInMax, stats.netOutMax))
        : undefined,
    [isNetwork, stats.netInMax, stats.netOutMax]
  )

  // 锁定横轴为当前选中时间窗口，避免节点离线数小时后把末尾空白拉平吞掉
  const xDomain = React.useMemo<[number | 'dataMin', number | 'dataMax']>(() => {
    if (historyFetchedAt && Number.isFinite(historyFetchedAt)) {
      const windowStart = historyFetchedAt - hours * 3_600_000
      const firstT = rawData[0]?.t
      const lastT = rawData[rawData.length - 1]?.t
      const minT =
        firstT !== undefined ? Math.min(windowStart, firstT) : windowStart
      const maxT =
        lastT !== undefined ? Math.max(historyFetchedAt, lastT) : historyFetchedAt
      return [minT, maxT]
    }
    return ['dataMin', 'dataMax']
  }, [historyFetchedAt, hours, rawData])

  const showStaticDot = rawData.length <= 2
  const allZeroLoss = isLoss && stats.lossMax === 0

  return (
    <div className="space-y-3.5">
      {/* 移动端使用固定列等分防止 360px 挤压；md 起再左右并排，消除 640px 溢出 */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <Tabs
          value={metric}
          onValueChange={(v) => setMetric(v as MetricKey)}
          className="w-full md:w-auto"
        >
          <TabsList
            className="grid h-9 w-full p-[3px] md:inline-flex md:w-fit"
            style={{
              gridTemplateColumns: `repeat(${metrics.length}, minmax(0, 1fr))`,
            }}
          >
            {metrics.map((m) => (
              <TabsTrigger
                key={m.key}
                value={m.key}
                className="min-w-0 px-1 py-1 text-xs md:flex-none md:px-2.5"
              >
                {m.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <Tabs
          value={String(hours)}
          onValueChange={(v) => onHoursChange(Number(v))}
          className="w-full md:w-auto"
        >
          <TabsList
            className="grid h-9 w-full p-[3px] md:inline-flex md:w-fit"
            style={{
              gridTemplateColumns: `repeat(${ranges.length}, minmax(0, 1fr))`,
            }}
          >
            {ranges.map((r) => (
              <TabsTrigger
                key={r.hours}
                value={String(r.hours)}
                className="min-w-0 px-1 py-1 text-xs md:flex-none md:px-2.5"
              >
                {r.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {/* 历史画布强制不透明纯底，避免壁纸穿透干扰曲线可读性 */}
      <div className="h-56 w-full rounded-lg bg-card pt-1.5 sm:h-64">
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
              margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            >
              <defs>
                <linearGradient
                  id={`${gradId}-single`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor={`var(--color-${metric})`}
                    stopOpacity={0.2}
                  />
                  <stop
                    offset="100%"
                    stopColor={`var(--color-${metric})`}
                    stopOpacity={0.01}
                  />
                </linearGradient>
                <linearGradient
                  id={`${gradId}-in`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor="var(--color-netIn)"
                    stopOpacity={0.18}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--color-netIn)"
                    stopOpacity={0.01}
                  />
                </linearGradient>
                <linearGradient
                  id={`${gradId}-out`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor="var(--color-netOut)"
                    stopOpacity={0.16}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--color-netOut)"
                    stopOpacity={0.01}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                strokeDasharray="3 3"
                strokeOpacity={0.45}
              />
              <XAxis
                dataKey="t"
                type="number"
                domain={xDomain}
                tickFormatter={(v: number) => timeLabel(v, hours)}
                tickLine={false}
                tickSize={0}
                axisLine={false}
                tickMargin={8}
                minTickGap={44}
                padding={{ left: 4, right: 4 }}
                tick={{ fontSize: 11 }}
              />
              <YAxis
                tickLine={false}
                tickSize={0}
                axisLine={false}
                width={isNetwork ? 52 : isLatency ? 48 : 40}
                tickMargin={6}
                tick={{ fontSize: 11 }}
                ticks={speedTicks}
                domain={
                  speedTicks
                    ? [0, speedTicks[speedTicks.length - 1] ?? 'auto']
                    : isLatency
                      ? ['auto', 'auto']
                      : isLoss
                        ? [0, stats.lossMax > 0 ? 'auto' : 1]
                        : undefined
                }
                tickFormatter={(v: number) =>
                  isNetwork
                    ? formatSpeedAxis(v)
                    : isLatency
                      ? `${Math.round(v)}ms`
                      : isLoss
                        ? formatLossAxis(v, stats.lossMax)
                        : metric === 'cpu' || metric === 'ram'
                          ? formatAxis(v, '%')
                          : formatAxis(v)
                }
              />
              <ChartTooltip
                cursor={{
                  stroke: 'var(--border)',
                  strokeWidth: 1,
                  strokeDasharray: '3 3',
                }}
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
                  {hasNetIn && (
                    <Area
                      type="linear"
                      dataKey="netIn"
                      stroke="var(--color-netIn)"
                      fill={`url(#${gradId}-in)`}
                      strokeWidth={1.75}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      dot={showStaticDot ? { r: 2.5 } : false}
                      activeDot={{ r: 3.5, strokeWidth: 2, stroke: 'var(--card)' }}
                      isAnimationActive={false}
                    />
                  )}
                  {hasNetOut && (
                    <Area
                      type="linear"
                      dataKey="netOut"
                      stroke="var(--color-netOut)"
                      fill={`url(#${gradId}-out)`}
                      strokeWidth={1.75}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      dot={showStaticDot ? { r: 2.5 } : false}
                      activeDot={{ r: 3.5, strokeWidth: 2, stroke: 'var(--card)' }}
                      isAnimationActive={false}
                    />
                  )}
                </>
              ) : isMulti ? (
                <>
                  {presentKeys.map((key) => (
                    <Area
                      key={key}
                      type="linear"
                      dataKey={key}
                      stroke={`var(--color-${key})`}
                      fill="transparent"
                      fillOpacity={0}
                      strokeWidth={1.75}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      dot={showStaticDot ? { r: 2.5 } : false}
                      activeDot={{ r: 3.5, strokeWidth: 2, stroke: 'var(--card)' }}
                      isAnimationActive={false}
                    />
                  ))}
                </>
              ) : (
                <Area
                  type="linear"
                  dataKey={metric}
                  stroke={`var(--color-${metric})`}
                  fill={`url(#${gradId}-single)`}
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  dot={showStaticDot ? { r: 2.5 } : false}
                  activeDot={{ r: 3.5, strokeWidth: 2, stroke: 'var(--card)' }}
                  isAnimationActive={false}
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
        <div className="space-y-3 border-t border-border/60 pt-3">
          {isNetwork ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>最高采样 Top {stats.peaks.length}</span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--network-ct)' }}
                    aria-hidden="true"
                  />
                  下行{' '}
                  {stats.netInCount > 0
                    ? `峰 ${formatSpeed(stats.netInMax)} / 均 ${formatSpeed(stats.netInAvg)}`
                    : '—'}
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--network-cm)' }}
                    aria-hidden="true"
                  />
                  上行{' '}
                  {stats.netOutCount > 0
                    ? `峰 ${formatSpeed(stats.netOutMax)} / 均 ${formatSpeed(stats.netOutAvg)}`
                    : '—'}
                </span>
              </div>
            </div>
          ) : isMulti ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {stats.perLine.map((line) => (
                  <div
                    key={line.key}
                    className="rounded-md bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="inline-block size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: line.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{line.label}</span>
                    </div>
                    <div className="mt-1 space-y-0.5 text-[11px] font-medium tabular-nums">
                      <div className="flex justify-between gap-2">
                        <span className="font-normal text-muted-foreground">
                          平均
                        </span>
                        <span>{fmtPeak(line.avg)}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-normal text-muted-foreground">
                          峰值
                        </span>
                        <span>{fmtPeak(line.max)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {allZeroLoss ? (
                <div className="text-xs text-muted-foreground">
                  当前时间范围内未检测到丢包
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">
                  全线路最高采样 Top {stats.peaks.length}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>最高采样 Top {stats.peaks.length}</span>
              <span className="tabular-nums">
                最大 {fmtPeak(stats.max)} · 平均 {fmtPeak(stats.avg)}
              </span>
            </div>
          )}

          {!allZeroLoss && stats.peaks.length > 0 && (
            <div className="space-y-1.5">
              {stats.peaks.map((p, idx) => {
                const ratio =
                  stats.peakMax > 0
                    ? Math.min(100, Math.max(0, (p.v / stats.peakMax) * 100))
                    : 0
                return (
                  <div
                    key={`${p.t}-${p.tag ?? ''}-${idx}`}
                    className="grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs"
                  >
                    <span className="w-24 text-muted-foreground tabular-nums sm:w-28">
                      {formatPeakTime(p.t, allPeaksSameDay)}
                    </span>
                    <div className="h-[3px] overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-foreground/55"
                        style={{ width: `${ratio}%` }}
                      />
                    </div>
                    <span className="text-right font-medium whitespace-nowrap tabular-nums">
                      {fmtPeak(p.v)}
                      {p.tag ? (
                        <span className="ml-1 text-[11px] font-normal text-muted-foreground">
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
