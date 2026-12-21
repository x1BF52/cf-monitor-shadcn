export interface Outage {
  start: number
  end: number
  ongoing: boolean
}

export interface OutageAnalysis {
  status: 'insufficient' | 'ok'
  outages: Outage[]
}

export interface ComputeOutagesOptions {
  /** 节点当前已被实时心跳确认在线，避免把过期历史快照末端误判为 ongoing 断线 */
  isLiveOnline?: boolean
  /** 历史快照的拉取时间，配合 isLiveOnline 界定有效统计末端 */
  snapshotEnd?: number
  /** 节点预期上报间隔（毫秒），作为少量样本时的参考下限 */
  expectedIntervalMs?: number
}

export function medianGap(sortedTimestamps: number[]): number {
  if (sortedTimestamps.length < 2) return 0
  const gaps: number[] = []
  for (let i = 1; i < sortedTimestamps.length; i += 1) {
    const prev = sortedTimestamps[i - 1]
    const curr = sortedTimestamps[i]
    if (prev !== undefined && curr !== undefined && curr > prev) {
      gaps.push(curr - prev)
    }
  }
  if (gaps.length === 0) return 0
  gaps.sort((a, b) => a - b)
  const mid = Math.floor(gaps.length / 2)
  if (gaps.length % 2 === 1) {
    return gaps[mid] ?? 0
  }
  const left = gaps[mid - 1] ?? 0
  const right = gaps[mid] ?? 0
  return (left + right) / 2
}

// 统一的异常空档阈值：供历史折线图断点与断线记录分析共享，确保图文结论完全一致
export function computeGapThreshold(
  sortedTimestamps: number[],
  expectedIntervalMs?: number
): number {
  const gap = medianGap(sortedTimestamps)
  const baseInterval =
    expectedIntervalMs && expectedIntervalMs > 0
      ? Math.min(gap || expectedIntervalMs, expectedIntervalMs * 2)
      : gap
  return Math.max(baseInterval * 3, 180_000)
}

// 按历史采样的空档估算断线/上报中断。
// 采样是降采样的，阈值取「中位采样间隔 × 3」，且不低于 3 分钟，避免把正常采样间隔当断线。
export function analyzeOutages(
  rows: { timestamp: number }[],
  since: number,
  now = Date.now(),
  options: ComputeOutagesOptions = {}
): OutageAnalysis {
  const windowEnd = Math.max(since, now)
  const seen = new Set<number>()
  const pts: number[] = []

  for (const row of rows) {
    const ts = row.timestamp
    if (!Number.isFinite(ts) || ts < since || ts > windowEnd || seen.has(ts)) {
      continue
    }
    seen.add(ts)
    pts.push(ts)
  }

  if (pts.length === 0) {
    return { status: 'insufficient', outages: [] }
  }

  pts.sort((a, b) => a - b)
  const threshold = computeGapThreshold(pts, options.expectedIntervalMs)

  const out: Outage[] = []
  const firstTs = pts[0] ?? since
  // 从首条有效采样开始检测空档，避免把“节点刚接入监控”或“历史保留截断”误报为大段断线
  let cursor = firstTs

  for (const ts of pts) {
    if (ts - cursor > threshold) {
      out.push({ start: cursor, end: ts, ongoing: false })
    }
    cursor = Math.max(cursor, ts)
  }

  // 若节点当前被实时 WS 确认在线，不因历史快照滞后而误报 ongoing 断线
  if (!options.isLiveOnline && windowEnd - cursor > threshold) {
    out.push({ start: cursor, end: windowEnd, ongoing: true })
  }

  return { status: 'ok', outages: out }
}

export function computeOutages(
  rows: { timestamp: number }[],
  since: number,
  now = Date.now(),
  options?: ComputeOutagesOptions
): Outage[] {
  return analyzeOutages(rows, since, now, options).outages
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 分钟'
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  const rem = minutes % 60
  if (hours < 24) return rem ? `${hours} 小时 ${rem} 分` : `${hours} 小时`
  const days = Math.floor(hours / 24)
  const h = hours % 24
  return h ? `${days} 天 ${h} 小时` : `${days} 天`
}
