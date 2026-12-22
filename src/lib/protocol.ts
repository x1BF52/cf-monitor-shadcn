import {
  applySampleIfNewer,
  NUMERIC_METRIC_KEYS,
  PING_METRIC_KEYS,
  sanitizeSamplePatch,
} from './server-sync.ts'
import type {
  ApiConfig,
  DiskIo,
  HistoryPoint,
  ReportUpdate,
  Server,
  ServersResponse,
} from './types.ts'

export type AccessState =
  | 'checking'
  | 'ready'
  | 'login-required'
  | 'verification-required'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : undefined
  }
  return undefined
}

function normalizeDiskIo(raw: unknown): DiskIo | undefined {
  if (!isRecord(raw)) return undefined
  const out: DiskIo = {}
  const keys = [
    'read_bps',
    'write_bps',
    'read_iops',
    'write_iops',
    'await_ms',
    'util',
  ] as const
  let hasAny = false
  for (const key of keys) {
    const n = toFiniteNumber(raw[key])
    if (n !== undefined) {
      out[key] = n
      hasAny = true
    }
  }
  return hasAny ? out : undefined
}

const SERVER_EXTRA_NUMERIC_KEYS = [
  'cpu_cores',
  'reset_day',
  'report_interval',
  'wss_report_interval',
  'sort_order',
  'last_updated',
] as const

function toOptionalBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (value === 1) return true
    if (value === 0) return false
    return undefined
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true' || normalized === '1') return true
    if (normalized === 'false' || normalized === '0') return false
  }
  return undefined
}

const CONFIG_BOOLEAN_KEYS = [
  'is_public',
  'authorization',
  'turnstile_enabled',
  'verified',
  'show_price',
  'show_expire',
  'show_value',
  'show_traffic',
  'show_three_net',
  'show_total_value',
  'show_remaining_value',
  'show_total_traffic',
] as const

// 归一化 /api/config，兼容 D1 常见的 0/1 或字符串布尔与字符串数字
export function normalizeConfig(raw: ApiConfig): ApiConfig {
  const rec = raw as unknown as Record<string, unknown>
  const out: ApiConfig = { ...raw }
  const outRec = out as unknown as Record<string, unknown>

  for (const key of CONFIG_BOOLEAN_KEYS) {
    if (key in rec) {
      const b = toOptionalBoolean(rec[key])
      if (b !== undefined) {
        outRec[key] = b
      } else {
        delete outRec[key]
      }
    }
  }

  if ('frontend_ws_timeout_minutes' in rec) {
    const n = toFiniteNumber(rec.frontend_ws_timeout_minutes)
    out.frontend_ws_timeout_minutes = n ?? 0
  }

  return out
}

// 统一归一化 HTTP 返回的 Server 节点，避免 D1 字符串或非法数值进入计算路径造成拼接或 NaN
export function normalizeServer(raw: Server): Server {
  const rec = raw as unknown as Record<string, unknown>
  const patch = sanitizeSamplePatch(rec)
  const out: Server = {
    ...raw,
    ...patch,
  }
  const outRec = out as unknown as Record<string, unknown>

  // 清除 raw 中非法但未被 sanitizeSamplePatch 覆盖的受控数值/探测字段，防止后续算术拼接
  for (const key of NUMERIC_METRIC_KEYS) {
    if (key in rec && !(key in patch)) {
      delete outRec[key]
    }
  }
  for (const key of PING_METRIC_KEYS) {
    if (key in rec && !(key in patch)) {
      delete outRec[key]
    }
  }

  for (const key of SERVER_EXTRA_NUMERIC_KEYS) {
    if (key in rec) {
      const n = toFiniteNumber(rec[key])
      if (n !== undefined) {
        outRec[key] = n
      } else {
        delete outRec[key]
      }
    }
  }

  const disk = normalizeDiskIo(rec.disk)
  if (disk) {
    out.disk = disk
  } else if ('disk' in rec) {
    out.disk = undefined
  }

  return out
}

// 合并 /api/servers 附带的 latestReportUpdates，让首屏与恢复前台立即体现 D1 快照之后的最新采样
export function applyLatestReportUpdates(
  servers: Server[],
  updates?: ReportUpdate[]
): Server[] {
  if (!Array.isArray(updates) || updates.length === 0 || servers.length === 0) {
    return servers
  }
  const map = new Map(servers.map((s) => [s.id, s]))
  let anyChanged = false

  for (const update of updates) {
    if (!update || typeof update.serverId !== 'string' || !update.serverId) {
      continue
    }
    const samples = Array.isArray(update.samples) ? update.samples : []
    if (samples.length === 0) continue

    const ordered = [...samples].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0))
    for (const sample of ordered) {
      const current = map.get(update.serverId)
      if (!current) continue
      const ts =
        toFiniteNumber(sample.ts) ?? toFiniteNumber(update.reportTs) ?? 0
      const applied = applySampleIfNewer(current, { ...sample, ts })
      if (applied.changed) {
        map.set(update.serverId, applied.server)
        anyChanged = true
      }
    }
  }

  return anyChanged ? servers.map((s) => map.get(s.id) ?? s) : servers
}

export function normalizeServersResponse(raw: ServersResponse): ServersResponse {
  const normalized = Array.isArray(raw.servers)
    ? raw.servers.map(normalizeServer)
    : []
  const merged = applyLatestReportUpdates(normalized, raw.latestReportUpdates)
  return {
    ...raw,
    servers: merged,
  }
}

const HISTORY_NUMERIC_KEYS = [
  'timestamp',
  'cpu',
  'ram_total',
  'ram_used',
  'disk_total',
  'disk_used',
  'processes',
  'net_in_speed',
  'net_out_speed',
  'tcp_conn',
  'udp_conn',
  'swap_total',
  'swap_used',
] as const

const HISTORY_PROBE_KEYS = [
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

export function normalizeHistoryPoints(raw: unknown): HistoryPoint[] {
  if (!Array.isArray(raw)) return []
  const out: HistoryPoint[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const ts = toFiniteNumber(item.timestamp)
    if (ts === undefined) continue
    const point: HistoryPoint = {
      ...(item as unknown as HistoryPoint),
      timestamp: ts,
    }
    for (const key of HISTORY_NUMERIC_KEYS) {
      if (key in item) {
        const n = toFiniteNumber(item[key])
        if (n !== undefined) {
          ;(point as unknown as Record<string, unknown>)[key] = n
        }
      }
    }
    for (const key of HISTORY_PROBE_KEYS) {
      if (key in item) {
        const v = item[key]
        if (v === null || typeof v === 'boolean') {
          ;(point as unknown as Record<string, unknown>)[key] = v
        } else {
          const n = toFiniteNumber(v)
          if (n !== undefined) {
            ;(point as unknown as Record<string, unknown>)[key] = n
          }
        }
      }
    }
    out.push(point)
  }
  return out
}

const SAMPLE_TO_HISTORY_KEYS = [
  'cpu',
  'ram_total',
  'ram_used',
  'disk_total',
  'disk_used',
  'net_in_speed',
  'net_out_speed',
  'load_avg',
  'processes',
  'tcp_conn',
  'udp_conn',
  'swap_total',
  'swap_used',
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

// 将单条实时 WS 样本转为可追加进历史曲线的数据点（仅写入有效字段，绝不写入 undefined 覆盖已有字段）
export function sampleToHistoryPoint(
  sampleTs: number,
  patch: Partial<Server>
): HistoryPoint | null {
  if (!Number.isFinite(sampleTs) || sampleTs <= 0) return null
  const out: HistoryPoint = { timestamp: sampleTs }
  const outRec = out as unknown as Record<string, unknown>
  const patchRec = patch as unknown as Record<string, unknown>
  let hasAnyMetric = false

  for (const key of SAMPLE_TO_HISTORY_KEYS) {
    if (key in patchRec && patchRec[key] !== undefined) {
      outRec[key] = patchRec[key]
      hasAnyMetric = true
    }
  }

  return hasAnyMetric ? out : null
}

function mergeTwoHistoryPoints(
  base: HistoryPoint,
  incoming: HistoryPoint
): HistoryPoint {
  const merged: HistoryPoint = { ...base }
  const mergedRec = merged as unknown as Record<string, unknown>
  const incomingRec = incoming as unknown as Record<string, unknown>
  for (const [k, v] of Object.entries(incomingRec)) {
    if (v !== undefined) {
      mergedRec[k] = v
    }
  }
  return merged
}

// 统一合并历史数据点（支持 HTTP 快照与 WS 实时追加）：
// - 相同时间戳字段级合并，绝不以 undefined 抹掉已有指标
// - 顺序追加走快速路径，乱序或重叠自动去重排序
// - 传入 windowMs 时按最新时间戳裁剪超出窗口的旧点
export function mergeHistoryPoints(
  existing: HistoryPoint[],
  incoming: HistoryPoint[],
  windowMs?: number
): HistoryPoint[] {
  if (incoming.length === 0) return existing

  // 顺序快速路径：existing 已有序、incoming 单调递增且严格晚于 existing 末尾
  if (existing.length > 0) {
    const lastExistingTs = existing[existing.length - 1]?.timestamp ?? -Infinity
    let strictlyIncreasing = true
    let prevTs = lastExistingTs
    for (const pt of incoming) {
      if (!Number.isFinite(pt.timestamp) || pt.timestamp <= prevTs) {
        strictlyIncreasing = false
        break
      }
      prevTs = pt.timestamp
    }
    if (strictlyIncreasing) {
      const combined = [...existing, ...incoming]
      if (!windowMs || windowMs <= 0) return combined
      const cutoff = prevTs - windowMs
      let firstValid = 0
      while (
        firstValid < combined.length &&
        (combined[firstValid]?.timestamp ?? 0) < cutoff
      ) {
        firstValid += 1
      }
      return firstValid > 0 ? combined.slice(firstValid) : combined
    }
  }

  let latestTs = -Infinity
  for (const pt of existing) {
    if (Number.isFinite(pt.timestamp) && pt.timestamp > latestTs) {
      latestTs = pt.timestamp
    }
  }
  for (const pt of incoming) {
    if (Number.isFinite(pt.timestamp) && pt.timestamp > latestTs) {
      latestTs = pt.timestamp
    }
  }
  if (!Number.isFinite(latestTs)) return []

  const cutoff =
    windowMs && windowMs > 0 ? latestTs - windowMs : Number.NEGATIVE_INFINITY
  const byTs = new Map<number, HistoryPoint>()

  for (const pt of existing) {
    if (!Number.isFinite(pt.timestamp) || pt.timestamp < cutoff) continue
    const prev = byTs.get(pt.timestamp)
    byTs.set(pt.timestamp, prev ? mergeTwoHistoryPoints(prev, pt) : pt)
  }
  for (const pt of incoming) {
    if (!Number.isFinite(pt.timestamp) || pt.timestamp < cutoff) continue
    const prev = byTs.get(pt.timestamp)
    byTs.set(pt.timestamp, prev ? mergeTwoHistoryPoints(prev, pt) : pt)
  }

  return Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp)
}

// 依据 CF-Server-Monitor /api/config 派生统一访问门禁状态
export function resolveAccessState(
  config: ApiConfig | null,
  configLoading: boolean
): AccessState {
  if (!config) {
    return configLoading ? 'checking' : 'ready'
  }
  if (config.is_public === false && config.authorization !== true) {
    return 'login-required'
  }
  if (
    config.turnstile_enabled === true &&
    config.verified !== true &&
    config.authorization !== true
  ) {
    return 'verification-required'
  }
  return 'ready'
}
