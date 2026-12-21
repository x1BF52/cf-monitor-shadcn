import { applySampleIfNewer, sanitizeSamplePatch } from './server-sync.ts'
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

// 统一归一化 HTTP 返回的 Server 节点，避免 D1 字符串数值进入计算路径造成拼接或 NaN
export function normalizeServer(raw: Server): Server {
  const rec = raw as unknown as Record<string, unknown>
  const patch = sanitizeSamplePatch(rec)
  const out: Server = {
    ...raw,
    ...patch,
  }

  for (const key of SERVER_EXTRA_NUMERIC_KEYS) {
    if (key in rec) {
      const n = toFiniteNumber(rec[key])
      if (n !== undefined) {
        ;(out as unknown as Record<string, unknown>)[key] = n
      }
    }
  }

  const disk = normalizeDiskIo(rec.disk)
  if (disk) {
    out.disk = disk
  } else if ('disk' in rec && rec.disk == null) {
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

// 将单条实时 WS 样本转为可追加进历史曲线的数据点（用于详情页短窗口平滑滚动）
export function sampleToHistoryPoint(
  sampleTs: number,
  patch: Partial<Server>
): HistoryPoint | null {
  if (!Number.isFinite(sampleTs) || sampleTs <= 0) return null
  if (Object.keys(patch).length === 0) return null
  return {
    timestamp: sampleTs,
    cpu: patch.cpu,
    ram_total: patch.ram_total,
    ram_used: patch.ram_used,
    disk_total: patch.disk_total,
    disk_used: patch.disk_used,
    net_in_speed: patch.net_in_speed,
    net_out_speed: patch.net_out_speed,
    load_avg: patch.load_avg,
    processes: patch.processes,
    tcp_conn: patch.tcp_conn,
    udp_conn: patch.udp_conn,
    swap_total: patch.swap_total,
    swap_used: patch.swap_used,
    ping_ct: patch.ping_ct,
    ping_cu: patch.ping_cu,
    ping_cm: patch.ping_cm,
    ping_bd: patch.ping_bd,
    ping_node_1: patch.ping_node_1,
    ping_node_2: patch.ping_node_2,
    ping_node_3: patch.ping_node_3,
    ping_node_4: patch.ping_node_4,
    loss_ct: patch.loss_ct,
    loss_cu: patch.loss_cu,
    loss_cm: patch.loss_cm,
    loss_bd: patch.loss_bd,
    loss_node_1: patch.loss_node_1,
    loss_node_2: patch.loss_node_2,
    loss_node_3: patch.loss_node_3,
    loss_node_4: patch.loss_node_4,
  }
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
