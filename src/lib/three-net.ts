import type { PingPoint, Server } from './types'

export type CarrierKey = 'ct' | 'cu' | 'cm' | 'bd'
export type HealthLevel = 'empty' | 'excellent' | 'good' | 'warn' | 'bad'

export interface PingScalarState {
  kind: 'disabled' | 'timeout' | 'none' | 'ok'
  value: number | null
}

export interface CarrierBucket {
  ts: number
  ping: number | null
  loss: number | null
  level: HealthLevel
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

// 数值文字的克制延迟分级：<100ms 柔绿，100-239ms 中性深色，>=240ms 柔和琥珀
export function latencyTextLevel(ms: number): 'excellent' | 'good' | 'warn' {
  if (ms < 100) return 'excellent'
  if (ms < 240) return 'good'
  return 'warn'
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
    // 无历史窗口点但有当前实时标量时，在末格体现实时状态
    const livePing = options?.livePing ?? null
    const liveLoss = options?.liveLoss ?? null
    if (options?.liveTimeout || livePing !== null || liveLoss !== null) {
      emptyBuckets[bucketCount - 1] = {
        ts: Date.now(),
        ping: livePing,
        loss: liveLoss,
        level: options?.liveTimeout
          ? 'bad'
          : combineBucketLevel(livePing, liveLoss),
      }
    }
    return emptyBuckets
  }

  const bucketMs = inferBucketMs(allTs, bucketCount, options?.windowHours)
  let maxTs = allTs[0] ?? 0
  for (const ts of allTs) {
    if (ts > maxTs) maxTs = ts
  }
  const firstSlotTs = maxTs - (bucketCount - 1) * bucketMs

  const pingByIdx = new Map<number, number>()
  const lossByIdx = new Map<number, number>()

  // 使用最近桶索引对齐，避免 ping / loss 时间戳相差几秒跨过整分边界导致错位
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

    // 末格同步实时标量：避免头部已显示当前丢包/超时但最后一格仍滞后
    if (i === bucketCount - 1) {
      if (ping === null && options?.livePing !== undefined && options.livePing !== null) {
        ping = options.livePing
      }
      if (options?.liveLoss !== undefined && options.liveLoss !== null) {
        loss = loss === null ? options.liveLoss : Math.max(loss, options.liveLoss)
      }
    }

    const level =
      i === bucketCount - 1 && options?.liveTimeout
        ? 'bad'
        : combineBucketLevel(ping, loss)

    buckets.push({
      ts: slotTs,
      ping,
      loss,
      level,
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

// 轻量实时线路解析：compact 卡片与详情页仅展示当前延迟/丢包，无需分配历史分桶数组
export function buildLiveCarriers(
  server: Server,
  netNames: { ct: string; cu: string; cm: string; bd: string }
): LiveCarrierSummary[] {
  const specs: {
    key: CarrierKey
    label: string
    hasPingKey: boolean
    pingRaw: unknown
    lossRaw: unknown
  }[] = [
    {
      key: 'ct',
      label: netNames.ct,
      hasPingKey: 'ping_ct' in server,
      pingRaw: server.ping_ct,
      lossRaw: server.loss_ct,
    },
    {
      key: 'cu',
      label: netNames.cu,
      hasPingKey: 'ping_cu' in server,
      pingRaw: server.ping_cu,
      lossRaw: server.loss_cu,
    },
    {
      key: 'cm',
      label: netNames.cm,
      hasPingKey: 'ping_cm' in server,
      pingRaw: server.ping_cm,
      lossRaw: server.loss_cm,
    },
    {
      key: 'bd',
      label: netNames.bd,
      hasPingKey: 'ping_bd' in server,
      pingRaw: server.ping_bd,
      lossRaw: server.loss_bd,
    },
  ]

  const out: LiveCarrierSummary[] = []
  for (const spec of specs) {
    const ping = parsePingScalar(spec.pingRaw, spec.hasPingKey)
    if (ping.kind === 'disabled') continue
    if (ping.kind !== 'ok' && ping.kind !== 'timeout') continue
    const loss = parseLossScalar(spec.lossRaw)
    out.push({
      key: spec.key,
      label: spec.label,
      ping,
      loss,
    })
  }
  return out
}

export function buildServerCarriers(
  server: Server,
  netNames: { ct: string; cu: string; cm: string; bd: string },
  options?: { bucketCount?: number; windowHours?: number }
): CarrierSummary[] {
  const specs: {
    key: CarrierKey
    label: string
    hasPingKey: boolean
    pingRaw: unknown
    lossRaw: unknown
  }[] = [
    {
      key: 'ct',
      label: netNames.ct,
      hasPingKey: 'ping_ct' in server,
      pingRaw: server.ping_ct,
      lossRaw: server.loss_ct,
    },
    {
      key: 'cu',
      label: netNames.cu,
      hasPingKey: 'ping_cu' in server,
      pingRaw: server.ping_cu,
      lossRaw: server.loss_cu,
    },
    {
      key: 'cm',
      label: netNames.cm,
      hasPingKey: 'ping_cm' in server,
      pingRaw: server.ping_cm,
      lossRaw: server.loss_cm,
    },
    {
      key: 'bd',
      label: netNames.bd,
      hasPingKey: 'ping_bd' in server,
      pingRaw: server.ping_bd,
      lossRaw: server.loss_bd,
    },
  ]

  const out: CarrierSummary[] = []
  for (const spec of specs) {
    const ping = parsePingScalar(spec.pingRaw, spec.hasPingKey)
    // ping_<carrier> === false 表示该节点禁用了此线路探测，自动隐藏
    if (ping.kind === 'disabled') continue
    const loss = parseLossScalar(spec.lossRaw)
    out.push({
      key: spec.key,
      label: spec.label,
      ping,
      loss,
      buckets: buildCarrierBuckets(server.ping, server.loss, spec.key, {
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
