import type { Sample, Server, WsBatchUpdate } from './types.ts'

export const NUMERIC_METRIC_KEYS = [
  'cpu',
  'ram_total',
  'ram_used',
  'swap_total',
  'swap_used',
  'disk_total',
  'disk_used',
  'net_in_speed',
  'net_out_speed',
  'net_rx',
  'net_tx',
  'net_rx_monthly',
  'net_tx_monthly',
  'processes',
  'tcp_conn',
  'udp_conn',
  'boot_time',
  'timestamp',
] as const

export const PING_METRIC_KEYS = [
  'ping_ct',
  'ping_cu',
  'ping_cm',
  'ping_bd',
  'ping_node_1',
  'ping_node_2',
  'ping_node_3',
  'ping_node_4',
  'loss_ct',
  'loss_cu',
  'loss_cm',
  'loss_bd',
  'loss_node_1',
  'loss_node_2',
  'loss_node_3',
  'loss_node_4',
] as const

const DYNAMIC_METRIC_KEYS: readonly (keyof Server)[] = [
  'cpu',
  'load_avg',
  'ram_total',
  'ram_used',
  'swap_total',
  'swap_used',
  'disk_total',
  'disk_used',
  'disk',
  'net_in_speed',
  'net_out_speed',
  'net_rx',
  'net_tx',
  'net_rx_monthly',
  'net_tx_monthly',
  'processes',
  'tcp_conn',
  'udp_conn',
  'boot_time',
  'ping',
  'loss',
  'ping_ct',
  'ping_cu',
  'ping_cm',
  'ping_bd',
  'ping_node_1',
  'ping_node_2',
  'ping_node_3',
  'ping_node_4',
  'loss_ct',
  'loss_cu',
  'loss_cm',
  'loss_bd',
  'loss_node_1',
  'loss_node_2',
  'loss_node_3',
  'loss_node_4',
  'last_updated',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

export function sanitizeSamplePatch(raw: unknown): Partial<Server> {
  if (!isRecord(raw)) return {}
  const out: Partial<Server> = {}

  for (const key of NUMERIC_METRIC_KEYS) {
    if (key in raw) {
      const n = toFiniteNumber(raw[key])
      if (n !== undefined) {
        out[key] = n
      }
    }
  }

  for (const key of PING_METRIC_KEYS) {
    if (key in raw) {
      const v = raw[key]
      if (v === null || typeof v === 'boolean') {
        out[key] = v
      } else {
        const n = toFiniteNumber(v)
        if (n !== undefined) out[key] = n
      }
    }
  }

  if (typeof raw.load_avg === 'string') {
    out.load_avg = raw.load_avg
  }
  if (isRecord(raw.disk)) {
    out.disk = raw.disk as Server['disk']
  }
  if (Array.isArray(raw.ping)) {
    out.ping = raw.ping as Server['ping']
  }
  if (Array.isArray(raw.loss)) {
    out.loss = raw.loss as Server['loss']
  }

  return out
}

export function parseWsBatchUpdate(raw: unknown): WsBatchUpdate | null {
  if (!isRecord(raw) || raw.type !== 'batchUpdate') return null
  if (!Array.isArray(raw.updates)) return null

  const batchTs = toFiniteNumber(raw.ts) ?? 0
  const updates: WsBatchUpdate['updates'] = []
  for (const item of raw.updates) {
    if (!isRecord(item)) continue
    const serverId = typeof item.serverId === 'string' ? item.serverId : ''
    const samples: Sample[] = []
    if (Array.isArray(item.samples)) {
      for (const s of item.samples) {
        if (!isRecord(s)) continue
        const ts = toFiniteNumber(s.ts) ?? batchTs
        const sample: Sample = { ts }
        if (isRecord(s.data)) sample.data = s.data as Partial<Server>
        if (isRecord(s.payload)) sample.payload = s.payload as Partial<Server>
        if (isRecord(s.metrics)) sample.metrics = s.metrics as Partial<Server>
        samples.push(sample)
      }
    }
    if (samples.length > 0) {
      updates.push({ serverId, samples })
    }
  }

  return {
    type: 'batchUpdate',
    ts: batchTs,
    updates,
  }
}

export function applySampleIfNewer(
  server: Server,
  sample: Sample,
  fallbackNow?: number
): { server: Server; changed: boolean } {
  const rawPatch = sample.data || sample.payload || sample.metrics
  const patch = sanitizeSamplePatch(rawPatch)
  // 无任何有效监控指标字段（排除仅含 timestamp 的空包）不得刷新节点心跳，避免离线节点被误刷回在线
  const hasMetricField = Object.keys(patch).some((key) => key !== 'timestamp')
  if (!hasMetricField) {
    return { server, changed: false }
  }

  const explicitTs =
    Number.isFinite(sample.ts) && sample.ts > 0 ? sample.ts : null
  const patchTs =
    typeof patch.timestamp === 'number' && patch.timestamp > 0
      ? patch.timestamp
      : null
  const sampleTs =
    explicitTs ?? patchTs ?? (fallbackNow && fallbackNow > 0 ? fallbackNow : null)
  if (sampleTs === null) {
    return { server, changed: false }
  }

  const currentTs = server.last_updated ?? 0
  if (currentTs > 0 && sampleTs < currentTs) {
    return { server, changed: false }
  }

  return {
    server: {
      ...server,
      ...patch,
      last_updated: Math.max(currentTs, sampleTs),
    },
    changed: true,
  }
}

// 合并 HTTP 快照与已有实时状态：
// 若本地实时数据比 HTTP 快照更新，则采纳 HTTP 的静态配置（名称、分组、计费、排序等）
// 但保留更新的实时动态指标，避免切回标签页时旧快照回滚最新监控值。
export function mergeServerSnapshot(
  prev: Server | undefined,
  incoming: Server
): Server {
  if (!prev) return incoming
  const prevTs = prev.last_updated ?? 0
  const nextTs = incoming.last_updated ?? 0
  if (prevTs <= nextTs) return incoming

  const merged: Server = { ...incoming }
  for (const key of DYNAMIC_METRIC_KEYS) {
    if (prev[key] !== undefined) {
      ;(merged as unknown as Record<string, unknown>)[key] = prev[key]
    }
  }
  return merged
}

export function mergeServerListSnapshot(
  prevList: Server[],
  incomingList: Server[]
): Server[] {
  if (prevList.length === 0) return incomingList
  const prevMap = new Map(prevList.map((s) => [s.id, s]))
  return incomingList.map((incoming) =>
    mergeServerSnapshot(prevMap.get(incoming.id), incoming)
  )
}
