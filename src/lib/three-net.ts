import type { PingPoint, Server } from './types'

export type CarrierKey = 'ct' | 'cu' | 'cm' | 'bd'
export type HealthLevel = 'empty' | 'excellent' | 'good' | 'warn' | 'bad'

export interface PingScalarState {
  kind: 'disabled' | 'none' | 'ok'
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

export function parsePingScalar(raw: unknown): PingScalarState {
  if (raw === false || raw === 'false') {
    return { kind: 'disabled', value: null }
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

// 延迟分级对齐 CF-Server-Monitor 官方阈值：<80ms 极佳，<160ms 良好，<240ms 偏高，>=240ms 较差
export function latencyLevel(ms: number): Exclude<HealthLevel, 'empty'> {
  if (ms < 80) return 'excellent'
  if (ms < 160) return 'good'
  if (ms < 240) return 'warn'
  return 'bad'
}

export function lossLevel(lossPct: number): Exclude<HealthLevel, 'empty'> {
  if (lossPct <= 0) return 'excellent'
  if (lossPct < 10) return 'warn'
  return 'bad'
}

const LEVEL_RANK: Record<HealthLevel, number> = {
  empty: 0,
  excellent: 1,
  good: 2,
  warn: 3,
  bad: 4,
}

export function combineBucketLevel(
  ping: number | null,
  loss: number | null
): HealthLevel {
  if (ping === null && loss === null) return 'empty'
  const pLevel: HealthLevel = ping !== null ? latencyLevel(ping) : 'empty'
  const lLevel: HealthLevel = loss !== null ? lossLevel(loss) : 'empty'
  return LEVEL_RANK[lLevel] > LEVEL_RANK[pLevel] ? lLevel : pLevel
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
  options?: { bucketCount?: number; windowHours?: number }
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
    return Array.from({ length: bucketCount }, () => ({
      ts: 0,
      ping: null,
      loss: null,
      level: 'empty' as const,
    }))
  }

  const bucketMs = inferBucketMs(allTs, bucketCount, options?.windowHours)
  let maxTs = allTs[0] ?? 0
  for (const ts of allTs) {
    if (ts > maxTs) maxTs = ts
  }
  const lastBucket = Math.floor(maxTs / bucketMs) * bucketMs

  const pingBySlot = new Map<number, number>()
  for (const item of pingList) {
    const slot = Math.floor(item.ts / bucketMs) * bucketMs
    pingBySlot.set(slot, item.val)
  }

  const lossBySlot = new Map<number, number>()
  for (const item of lossList) {
    const slot = Math.floor(item.ts / bucketMs) * bucketMs
    lossBySlot.set(slot, item.val)
  }

  const buckets: CarrierBucket[] = []
  for (let i = 0; i < bucketCount; i += 1) {
    const slotTs = lastBucket - (bucketCount - 1 - i) * bucketMs
    const ping = pingBySlot.get(slotTs) ?? null
    const loss = lossBySlot.get(slotTs) ?? null
    buckets.push({
      ts: slotTs,
      ping,
      loss,
      level: combineBucketLevel(ping, loss),
    })
  }
  return buckets
}

export function buildServerCarriers(
  server: Server,
  netNames: { ct: string; cu: string; cm: string; bd: string },
  options?: { bucketCount?: number; windowHours?: number }
): CarrierSummary[] {
  const specs: {
    key: CarrierKey
    label: string
    pingRaw: unknown
    lossRaw: unknown
  }[] = [
    { key: 'ct', label: netNames.ct, pingRaw: server.ping_ct, lossRaw: server.loss_ct },
    { key: 'cu', label: netNames.cu, pingRaw: server.ping_cu, lossRaw: server.loss_cu },
    { key: 'cm', label: netNames.cm, pingRaw: server.ping_cm, lossRaw: server.loss_cm },
    { key: 'bd', label: netNames.bd, pingRaw: server.ping_bd, lossRaw: server.loss_bd },
  ]

  const out: CarrierSummary[] = []
  for (const spec of specs) {
    const ping = parsePingScalar(spec.pingRaw)
    // ping_<carrier> === false 表示该节点禁用了此线路探测，自动隐藏
    if (ping.kind === 'disabled') continue
    out.push({
      key: spec.key,
      label: spec.label,
      ping,
      loss: parseLossScalar(spec.lossRaw),
      buckets: buildCarrierBuckets(server.ping, server.loss, spec.key, options),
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
