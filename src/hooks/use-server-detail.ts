import * as React from 'react'

import { useMonitorSocket } from '@/hooks/use-monitor-socket'
import {
  fetchHistory,
  fetchServer,
  isAuthError,
  isForbiddenError,
} from '@/lib/api'
import { mergeHistoryPoints, sampleToHistoryPoint } from '@/lib/protocol'
import {
  applySampleIfNewer,
  mergeServerSnapshot,
  sanitizeSamplePatch,
} from '@/lib/server-sync'
import type { HistoryPoint, Sample, Server, WsBatchUpdate } from '@/lib/types'

interface HistorySnapshot {
  key: string
  tick: number
  data: HistoryPoint[]
  fetchedAt: number | null
  error: string | null
}

interface UseServerDetailOptions {
  initialHours?: number
  wsTimeoutMinutes?: number
  enabled?: boolean
  onAuthError?: () => void
  onForbiddenError?: () => void
}

// 恢复前台时根据时间窗口决定历史快照新鲜度，避免切标签页高频重复读 D1
function historyFreshnessMs(hours: number): number {
  if (hours <= 1) return 30_000
  if (hours <= 24) return 120_000
  return 300_000
}

// 注意：调用方应按 `key={id}` 挂载详情内容组件，让节点切换自然创建全新状态，
// 避免在 effect 中同步重置 state 触发重复历史请求。
export function useServerDetail(
  id: string,
  {
    initialHours = 1,
    wsTimeoutMinutes = 0,
    enabled = true,
    onAuthError,
    onForbiddenError,
  }: UseServerDetailOptions = {}
) {
  const [server, setServer] = React.useState<Server | null>(null)
  const [serverLoading, setServerLoading] = React.useState(true)
  const [serverError, setServerError] = React.useState<string | null>(null)

  const [hours, setHours] = React.useState(initialHours)
  const [historyReloadTick, setHistoryReloadTick] = React.useState(0)
  const requestKey = `${id}:${hours}`
  const [historyState, setHistoryState] = React.useState<HistorySnapshot>({
    key: '',
    tick: -1,
    data: [],
    fetchedAt: null,
    error: null,
  })

  const serverSeqRef = React.useRef(0)
  const serverAbortRef = React.useRef<AbortController | null>(null)
  const historySeqRef = React.useRef(0)
  const historyAbortRef = React.useRef<AbortController | null>(null)
  const hoursRef = React.useRef(hours)
  const historyTickRef = React.useRef(historyReloadTick)
  const historyMetaRef = React.useRef<{
    key: string
    fetchedAt: number | null
    error: string | null
  }>({ key: '', fetchedAt: null, error: null })
  const hasServerRef = React.useRef(false)
  // 若 WS 首包比 HTTP 快照更早到达，暂存并在 HTTP 返回后立即合并，避免首包丢失
  const pendingSamplesRef = React.useRef<Sample[]>([])
  const onAuthErrorRef = React.useRef(onAuthError)
  const onForbiddenErrorRef = React.useRef(onForbiddenError)

  React.useEffect(() => {
    hoursRef.current = hours
  }, [hours])

  React.useEffect(() => {
    historyTickRef.current = historyReloadTick
  }, [historyReloadTick])

  React.useEffect(() => {
    historyMetaRef.current = {
      key: historyState.key,
      fetchedAt: historyState.fetchedAt,
      error: historyState.error,
    }
  }, [historyState.key, historyState.fetchedAt, historyState.error])

  React.useEffect(() => {
    hasServerRef.current = server !== null
  }, [server])

  React.useEffect(() => {
    onAuthErrorRef.current = onAuthError
  }, [onAuthError])

  React.useEffect(() => {
    onForbiddenErrorRef.current = onForbiddenError
  }, [onForbiddenError])

  const loadServerSnapshot = React.useCallback(
    (options: { silent?: boolean } = {}) => {
      const { silent = false } = options
      serverAbortRef.current?.abort()
      const controller = new AbortController()
      serverAbortRef.current = controller
      const seq = ++serverSeqRef.current

      fetchServer(id, { signal: controller.signal })
        .then((data) => {
          if (seq !== serverSeqRef.current || controller.signal.aborted) return
          // 在状态更新器外部取出缓存样本，确保 updater 纯净且可重放
          const pending =
            pendingSamplesRef.current.length > 0
              ? pendingSamplesRef.current.splice(0)
              : []
          setServer((prev) => {
            let next =
              prev && prev.id === data.id
                ? mergeServerSnapshot(prev, data)
                : data
            for (const sample of pending) {
              const applied = applySampleIfNewer(next, sample)
              if (applied.changed) next = applied.server
            }
            return next
          })
          setServerError(null)
        })
        .catch((err: unknown) => {
          if (
            seq !== serverSeqRef.current ||
            controller.signal.aborted ||
            (err instanceof Error && err.name === 'AbortError')
          ) {
            return
          }
          if (isAuthError(err)) {
            onAuthErrorRef.current?.()
            return
          }
          if (isForbiddenError(err)) {
            onForbiddenErrorRef.current?.()
            return
          }
          if (!silent || !hasServerRef.current) {
            setServerError(err instanceof Error ? err.message : String(err))
          }
        })
        .finally(() => {
          if (seq === serverSeqRef.current && !controller.signal.aborted) {
            setServerLoading(false)
          }
        })
    },
    [id]
  )

  const loadHistorySnapshot = React.useCallback(
    (
      targetHours: number,
      options: { silent?: boolean; force?: boolean; tick?: number } = {}
    ) => {
      const { silent = false, force = false } = options
      const targetKey = `${id}:${targetHours}`
      const targetTick = options.tick ?? historyTickRef.current
      const meta = historyMetaRef.current

      if (
        !force &&
        meta.key === targetKey &&
        !meta.error &&
        meta.fetchedAt !== null &&
        Date.now() - meta.fetchedAt < historyFreshnessMs(targetHours)
      ) {
        return
      }

      historyAbortRef.current?.abort()
      const controller = new AbortController()
      historyAbortRef.current = controller
      const seq = ++historySeqRef.current

      fetchHistory(id, targetHours, { signal: controller.signal })
        .then((rows) => {
          if (seq !== historySeqRef.current || controller.signal.aborted) return
          const httpRows = Array.isArray(rows) ? rows : []
          const fetchedAt = Date.now()
          setHistoryState((prev) => {
            // 若 HTTP 请求期间 WS 已追加更新的实时点，按时间戳合并保留，绝不回滚覆盖
            let merged = httpRows
            if (
              prev.key === targetKey &&
              !prev.error &&
              prev.data.length > 0 &&
              targetHours <= 24
            ) {
              const latestHttpTs = httpRows.reduce(
                (max, row) => (row.timestamp > max ? row.timestamp : max),
                Number.NEGATIVE_INFINITY
              )
              const newerWsPoints = prev.data.filter(
                (pt) => pt.timestamp >= latestHttpTs
              )
              if (newerWsPoints.length > 0) {
                merged = mergeHistoryPoints(
                  httpRows,
                  newerWsPoints,
                  targetHours * 3_600_000
                )
              }
            }
            return {
              key: targetKey,
              tick: targetTick,
              data: merged,
              fetchedAt,
              error: null,
            }
          })
        })
        .catch((err: unknown) => {
          if (
            seq !== historySeqRef.current ||
            controller.signal.aborted ||
            (err instanceof Error && err.name === 'AbortError')
          ) {
            return
          }
          if (isAuthError(err)) {
            onAuthErrorRef.current?.()
            return
          }
          if (isForbiddenError(err)) {
            onForbiddenErrorRef.current?.()
            return
          }
          if (!silent || meta.key !== targetKey) {
            setHistoryState({
              key: targetKey,
              tick: targetTick,
              data: [],
              fetchedAt: null,
              error: err instanceof Error ? err.message : String(err),
            })
          }
        })
    },
    [id]
  )

  // 首次加载节点详情
  React.useEffect(() => {
    if (!enabled) return
    loadServerSnapshot({ silent: false })
    return () => {
      serverSeqRef.current += 1
      serverAbortRef.current?.abort()
    }
  }, [enabled, loadServerSnapshot])

  // 首次或切换时间窗口/手动刷新时拉取历史曲线
  React.useEffect(() => {
    if (!enabled) return
    loadHistorySnapshot(hours, {
      silent: false,
      force: true,
      tick: historyReloadTick,
    })
    return () => {
      historySeqRef.current += 1
      historyAbortRef.current?.abort()
    }
  }, [enabled, hours, historyReloadTick, loadHistorySnapshot])

  const handleFlush = React.useCallback(
    (batches: WsBatchUpdate[]) => {
      const relevantSamples = batches.flatMap((msg) =>
        msg.updates
          .filter((u) => !u.serverId || u.serverId === id)
          .flatMap((u) => u.samples)
      )
      if (relevantSamples.length === 0) return

      if (!hasServerRef.current) {
        // HTTP 快照尚未返回，先在 updater 外缓存最新 20 条样本，待快照返回后补齐
        pendingSamplesRef.current = [
          ...pendingSamplesRef.current,
          ...relevantSamples,
        ].slice(-20)
      } else {
        setServer((prev) => {
          if (!prev) return prev
          let next = prev
          let changed = false
          for (const sample of relevantSamples) {
            const applied = applySampleIfNewer(next, sample)
            if (applied.changed) {
              next = applied.server
              changed = true
            }
          }
          return changed ? next : prev
        })
      }

      // 短/中时间窗口（<= 24h）将实时样本平滑追加到历史曲线，盯盘无需手动刷新
      const currentHours = hoursRef.current
      if (currentHours <= 24) {
        const addedPoints: HistoryPoint[] = []
        for (const sample of relevantSamples) {
          const patch = sanitizeSamplePatch(
            sample.data || sample.payload || sample.metrics
          )
          const ts =
            Number.isFinite(sample.ts) && sample.ts > 0
              ? sample.ts
              : typeof patch.timestamp === 'number' && patch.timestamp > 0
                ? patch.timestamp
                : 0
          const pt = sampleToHistoryPoint(ts, patch)
          if (pt) addedPoints.push(pt)
        }

        if (addedPoints.length > 0) {
          const targetKey = `${id}:${currentHours}`
          const windowMs = currentHours * 3_600_000
          setHistoryState((prev) => {
            if (prev.key !== targetKey || prev.error) return prev
            return {
              ...prev,
              data: mergeHistoryPoints(prev.data, addedPoints, windowMs),
              fetchedAt: Date.now(),
            }
          })
        }
      }
    },
    [id]
  )

  const handleResume = React.useCallback(() => {
    loadServerSnapshot({ silent: true })
    loadHistorySnapshot(hoursRef.current, { silent: true, force: false })
  }, [loadServerSnapshot, loadHistorySnapshot])

  const { connection, pausedAt, reconnect } = useMonitorSocket({
    path: `/api/ws?subscribe=${encodeURIComponent(id)}`,
    enabled,
    timeoutMinutes: wsTimeoutMinutes,
    onFlush: handleFlush,
    onResume: handleResume,
  })

  const historyMatchesKey = historyState.key === requestKey
  const history = historyMatchesKey ? historyState.data : []
  const historyError = historyMatchesKey ? historyState.error : null
  const historyFetchedAt = historyMatchesKey ? historyState.fetchedAt : null
  const historyLoading =
    enabled && (!historyMatchesKey || historyState.tick !== historyReloadTick)

  const retryServer = React.useCallback(() => {
    setServerLoading(true)
    setServerError(null)
    loadServerSnapshot({ silent: false })
  }, [loadServerSnapshot])

  const retryHistory = React.useCallback(() => {
    setHistoryReloadTick((n) => n + 1)
  }, [])

  return {
    server,
    serverLoading: enabled ? serverLoading : false,
    serverError,
    history,
    historyLoading,
    historyError,
    historyFetchedAt,
    hours,
    setHours,
    connection,
    pausedAt,
    reconnect,
    retryServer,
    retryHistory,
  }
}
