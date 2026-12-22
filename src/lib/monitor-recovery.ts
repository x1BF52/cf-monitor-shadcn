// 监控连接恢复与历史快照时间策略。
// 保持为纯函数，便于使用 Node 原生测试覆盖边界。

export const WS_SILENCE_CHECK_MS = 30_000
export const WS_SILENCE_THRESHOLD_MS = 240_000
export const SERVER_VISIBILITY_TTL_MS = 20_000

const INITIAL_RETRY_DELAYS_MS = [
  3_000,
  6_000,
  12_000,
  24_000,
] as const

export function initialRetryDelayMs(
  attempt: number,
  status?: number
): number | null {
  if (!Number.isInteger(attempt) || attempt < 0) return null

  // HTTP 客户端错误不自动重试，包括鉴权、验证及限流错误。
  if (status !== undefined && (status < 500 || status >= 600)) {
    return null
  }

  return INITIAL_RETRY_DELAYS_MS[attempt] ?? null
}

export function shouldRecoverSilentSocket({
  now,
  openedAt,
  lastFrameAt,
  latestReportAt,
  recoveredThrough,
}: {
  now: number
  openedAt: number
  lastFrameAt: number
  latestReportAt: number
  recoveredThrough: number
}): boolean {
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(openedAt) ||
    !Number.isFinite(lastFrameAt) ||
    !Number.isFinite(latestReportAt) ||
    !Number.isFinite(recoveredThrough)
  ) {
    return false
  }

  if (openedAt <= 0 || lastFrameAt <= 0 || latestReportAt <= 0) {
    return false
  }

  // 同一份上报数据只能触发一次主动恢复。
  if (latestReportAt <= recoveredThrough) return false

  // 长期没有上报的静默站点不主动重连。
  // 允许首次 HTTP 快照略早于 WS 建连。
  if (latestReportAt < openedAt - 60_000) return false

  // 防止异常的未来时间戳驱动恢复。
  if (latestReportAt > now + 60_000) return false

  return now - lastFrameAt >= WS_SILENCE_THRESHOLD_MS
}

export function shouldRefreshServerSnapshot(
  reason: 'visibility' | 'manual' | 'reconnect',
  lastFetchedAt: number,
  now: number
): boolean {
  if (reason !== 'visibility') return true

  if (
    !Number.isFinite(lastFetchedAt) ||
    !Number.isFinite(now) ||
    lastFetchedAt <= 0
  ) {
    return true
  }

  const elapsed = now - lastFetchedAt

  return elapsed < 0 || elapsed >= SERVER_VISIBILITY_TTL_MS
}

export function syncHistorySnapshotTick<
  T extends { key: string; tick: number },
>(
  snapshot: T,
  targetKey: string,
  targetTick: number
): T {
  if (snapshot.key !== targetKey || snapshot.tick >= targetTick) {
    return snapshot
  }

  return {
    ...snapshot,
    tick: targetTick,
  }
}

// 24 小时以内的历史会持续追加实时数据。
// 更长窗口是静态 HTTP 快照，统计时间边界必须与快照保持一致。
export function resolveHistoryAnalysisEnd(
  hours: number,
  historyFetchedAt: number | null,
  liveEnd: number
): number {
  if (
    hours > 24 &&
    historyFetchedAt !== null &&
    Number.isFinite(historyFetchedAt) &&
    historyFetchedAt > 0
  ) {
    return historyFetchedAt
  }

  return liveEnd
}
