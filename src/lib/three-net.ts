import type { PingPoint, Server } from './types.ts'

export type BuiltinCarrierKey = 'ct' | 'cu' | 'cm' | 'bd'
export type ExtraCarrierKey = 'node_1' | 'node_2' | 'node_3' | 'node_4'
export type CarrierKey = BuiltinCarrierKey | ExtraCarrierKey
export type HealthLevel = 'empty' | 'excellent' | 'good' | 'warn' | 'bad'

export interface NetNames {
  ct: string
  cu: string
  cm: string
  bd: string
  node_1?: string
  node_2?: string
  node_3?: string
  node_4?: string
}

export const ALL_CARRIER_KEYS: readonly CarrierKey[] = [
  'ct',
  'cu',
  'cm',
  'bd',
  'node_1',
  'node_2',
  'node_3',
  'node_4',
] as const

export const CARRIER_COLORS: Record<CarrierKey, string> = {
  ct: 'var(--network-ct)',
  cu: 'var(--network-cu)',
  cm: 'var(--network-cm)',
  bd: 'var(--network-bgp)',
  node_1: '#0891b2',
  node_2: '#7c3aed',
  node_3: '#db2777',
  node_4: '#64748b',
}

const DEFAULT_CARRIER_LABELS: Record<CarrierKey, string> = {
  ct: '电信',
  cu: '联通',
  cm: '移动',
  bd: 'BGP',
  node_1: 'Node 1',
  node_2: 'Node 2',
  node_3: 'Node 3',
  node_4: 'Node 4',
}

const PING_SCALAR_KEY: Record<CarrierKey, keyof Server> = {
  ct: 'ping_ct',
  cu: 'ping_cu',
  cm: 'ping_cm',
  bd: 'ping_bd',
  node_1: 'ping_node_1',
  node_2: 'ping_node_2',
  node_3: 'ping_node_3',
  node_4: 'ping_node_4',
}

const LOSS_SCALAR_KEY: Record<CarrierKey, keyof Server> = {
  ct: 'loss_ct',
  cu: 'loss_cu',
  cm: 'loss_cm',
  bd: 'loss_bd',
  node_1: 'loss_node_1',
  node_2: 'loss_node_2',
  node_3: 'loss_node_3',
  node_4: 'loss_node_4',
}

export function resolveCarrierLabel(key: CarrierKey, netNames?: NetNames): string {
  const custom = netNames?.[key]?.trim()
  return custom || DEFAULT_CARRIER_LABELS[key]
}

export interface PingScalarState {
  kind: 'disabled' | 'timeout' | 'none' | 'ok'
  value: number | null
}

export interface CarrierBucket {
  ts: number
  ping: number | null
  loss: number | null
  level: HealthLevel
  timeout?: boolean
}

export interface CarrierSummary {
  key: CarrierKey
  label: string
  ping: PingScalarState
  loss: number | null
  buckets: CarrierBucket[]
}

export function parsePingScalar(
  raw: unknown,
  hasKey = true
): PingScalarState {
  if (raw === false || raw === 'false') {
    return { kind: 'disabled', value: null }
  }
  if (raw === null && hasKey) {
    return { kind: 'timeout', value: null }
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return { kind: 'ok', value: raw }
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw)
    if (Number.isFinite(n) && n >= 0) {
      return { kind: 'ok', value: n }
    }
  }
  return { kind: 'none', value: null }
}

export function parseLossScalar(raw: unknown): number | null {
  if (raw === false || raw === 'false' || raw === null || raw === undefined) {
    return null
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.min(100, raw)
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw)
    if (Number.isFinite(n) && n >= 0) {
      return Math.min(100, n)
    }
  }
  return null
}

// 数值文字的冷静延迟分级：可达高延迟保持中性深色，仅丢包/超时才给告警色
export function latencyTextLevel(ms: number): 'excellent' | 'good' {
  if (ms < 120) return 'excellent'
  return 'good'
}

// 丢包率分级：0% 正常，(0, 10%) 柔和琥珀，>=10% 柔和红
export function lossLevel(lossPct: number): 'excellent' | 'warn' | 'bad' {
  if (lossPct <= 0) return 'excellent'
  if (lossPct < 10) return 'warn'
  return 'bad'
}

// 状态条桶位健康度：
// 把红/琥珀留给真正的丢包与超时；无丢包时仅区分直连低延迟（柔绿）与高延迟通达（淡灰蓝），
// 避免海外高延迟机器整排爆红破坏极简视觉层次。
export function combineBucketLevel(
  ping: number | null,
  loss: number | null
): HealthLevel {
  if (ping === null && loss === null) return 'empty'
  if (loss !== null && loss >= 10) return 'bad'
  if (loss !== null && loss > 0) return 'warn'
  if (ping === null) return 'excellent' // loss === 0 且无延迟数值
  return ping < 120 ? 'excellent' : 'good'
}

function inferBucketMs(
  timestamps: number[],
  bucketCount: number,
  windowHours?: number
): number {
  if (windowHours && windowHours > 0 && bucketCount > 0) {
    return Math.max(60_000, Math.round((windowHours * 3_600_000) / bucketCount))
  }
  if (timestamps.length >= 2) {
    const sorted = [...timestamps].sort((a, b) => a - b)
    const gaps: number[] = []
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1]
      const curr = sorted[i]
      if (prev !== undefined && curr !== undefined && curr > prev) {
        gaps.push(curr - prev)
      }
    }
    if (gaps.length > 0) {
      gaps.sort((a, b) => a - b)
      const mid = Math.floor(gaps.length / 2)
      const med = gaps[mid] ?? 300_000
      if (med >= 30_000) return med
    }
  }
  return 300_000
}

export function buildCarrierBuckets(
  pingPoints: PingPoint[] | undefined,
  lossPoints: PingPoint[] | undefined,
  key: CarrierKey,
  options?: {
    bucketCount?: number
    windowHours?: number
    livePing?: number | null
    liveLoss?: number | null
    liveTimeout?: boolean
  }
): CarrierBucket[] {
  const bucketCount = Math.min(24, Math.max(12, options?.bucketCount ?? 20))
  const pingList: { ts: number; val: number }[] = []
  const lossList: { ts: number; val: number }[] = []

  for (const p of pingPoints || []) {
    if (!p || !Number.isFinite(p.ts)) continue
    const v = p[key]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      pingList.push({ ts: p.ts, val: v })
    }
  }

  for (const p of lossPoints || []) {
    if (!p || !Number.isFinite(p.ts)) continue
    const v = p[key]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      lossList.push({ ts: p.ts, val: Math.min(100, v) })
    }
  }

  const allTs: number[] = []
  for (const item of pingList) allTs.push(item.ts)
  for (const item of lossList) allTs.push(item.ts)

  if (allTs.length === 0) {
    const emptyBuckets: CarrierBucket[] = Array.from(
      { length: bucketCount },
      () => ({
        ts: 0,
        ping: null,
        loss: null,
        level: 'empty' as const,
      })
    )
    const livePing = options?.livePing ?? null
    const liveLoss = options?.liveLoss ?? null
    if (options?.liveTimeout) {
      emptyBuckets[bucketCount - 1] = {
        ts: 0,
        ping: null,
        loss: liveLoss,
        level: 'bad',
        timeout: true,
      }
    } else if (livePing !== null || liveLoss !== null) {
      emptyBuckets[bucketCount - 1] = {
        ts: 0,
        ping: livePing,
        loss: liveLoss,
        level: combineBucketLevel(livePing, liveLoss),
      }
    }
    return emptyBuckets
  }

  const latestTs = Math.max(...allTs)
  const bucketMs = inferBucketMs(allTs, bucketCount, options?.windowHours)
  const firstSlotTs = latestTs - (bucketCount - 1) * bucketMs

  const pingByIdx = new Map<number, number>()
  const lossByIdx = new Map<number, number>()

  for (const item of pingList) {
    const idx = Math.round((item.ts - firstSlotTs) / bucketMs)
    if (idx >= 0 && idx < bucketCount) {
      pingByIdx.set(idx, item.val)
    }
  }

  for (const item of lossList) {
    const idx = Math.round((item.ts - firstSlotTs) / bucketMs)
    if (idx >= 0 && idx < bucketCount) {
      const prev = lossByIdx.get(idx)
      lossByIdx.set(idx, prev === undefined ? item.val : Math.max(prev, item.val))
    }
  }

  const buckets: CarrierBucket[] = []
  for (let i = 0; i < bucketCount; i += 1) {
    const slotTs = firstSlotTs + i * bucketMs
    let ping = pingByIdx.get(i) ?? null
    let loss = lossByIdx.get(i) ?? null

    if (i === bucketCount - 1) {
      if (ping === null && options?.livePing !== undefined && options.livePing !== null) {
        ping = options.livePing
      }
      if (options?.liveLoss !== undefined && options.liveLoss !== null) {
        loss = loss === null ? options.liveLoss : Math.max(loss, options.liveLoss)
      }
    }

    const isLiveTimeoutBucket = i === bucketCount - 1 && Boolean(options?.liveTimeout)
    const level = isLiveTimeoutBucket
      ? 'bad'
      : combineBucketLevel(ping, loss)

    buckets.push({
      ts: slotTs,
      ping,
      loss,
      level,
      timeout: isLiveTimeoutBucket || undefined,
    })
  }
  return buckets
}

export interface LiveCarrierSummary {
  key: CarrierKey
  label: string
  ping: PingScalarState
  loss: number | null
}

// 轻量实时线路解析：支持内置 4 路 + node_1..4 扩展探测，自动跳过未启用/无数据线路
export function buildLiveCarriers(
  server: Server,
  netNames?: NetNames
): LiveCarrierSummary[] {
  const out: LiveCarrierSummary[] = []
  for (const key of ALL_CARRIER_KEYS) {
    const pingKey = PING_SCALAR_KEY[key]
    const lossKey = LOSS_SCALAR_KEY[key]
    const ping = parsePingScalar(server[pingKey], pingKey in server)
    if (ping.kind === 'disabled') continue
    if (ping.kind !== 'ok' && ping.kind !== 'timeout') continue
    const loss = parseLossScalar(server[lossKey])
    out.push({
      key,
      label: resolveCarrierLabel(key, netNames),
      ping,
      loss,
    })
  }
  return out
}

// 极简横条最多显示 4 路：超过 4 路时优先保留异常（超时/丢包）线路，其余折叠为 +N
export function selectCompactCarriers(
  carriers: LiveCarrierSummary[],
  maxVisible = 4
): { visible: LiveCarrierSummary[]; hiddenCount: number } {
  if (carriers.length <= maxVisible) {
    return { visible: carriers, hiddenCount: 0 }
  }
  const abnormal: LiveCarrierSummary[] = []
  const normal: LiveCarrierSummary[] = []
  for (const c of carriers) {
    if (c.ping.kind === 'timeout' || (c.loss !== null && c.loss > 0)) {
      abnormal.push(c)
    } else {
      normal.push(c)
    }
  }
  const visible = [...abnormal, ...normal].slice(0, maxVisible)
  return { visible, hiddenCount: carriers.length - visible.length }
}

function hasCarrierHistory(
  points: PingPoint[] | undefined,
  key: CarrierKey
): boolean {
  if (!points || points.length === 0) return false
  for (const p of points) {
    const v = p?.[key]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return true
  }
  return false
}

export function buildServerCarriers(
  server: Server,
  netNames?: NetNames,
  options?: { bucketCount?: number; windowHours?: number }
): CarrierSummary[] {
  const out: CarrierSummary[] = []
  for (const key of ALL_CARRIER_KEYS) {
    const pingKey = PING_SCALAR_KEY[key]
    const lossKey = LOSS_SCALAR_KEY[key]
    const ping = parsePingScalar(server[pingKey], pingKey in server)
    // ping_<carrier> === false 表示该节点禁用了此线路探测，自动隐藏
    if (ping.kind === 'disabled') continue
    const loss = parseLossScalar(server[lossKey])

    // 扩展节点 node_1..4 若既无实时标量也无历史样本，不占空位
    const isExtra = key.startsWith('node_')
    if (
      isExtra &&
      ping.kind === 'none' &&
      loss === null &&
      !hasCarrierHistory(server.ping, key) &&
      !hasCarrierHistory(server.loss, key)
    ) {
      continue
    }

    out.push({
      key,
      label: resolveCarrierLabel(key, netNames),
      ping,
      loss,
      buckets: buildCarrierBuckets(server.ping, server.loss, key, {
        ...options,
        livePing: ping.value,
        liveLoss: loss,
        liveTimeout: ping.kind === 'timeout',
      }),
    })
  }
  return out
}

export function formatBucketTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return ''
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}
