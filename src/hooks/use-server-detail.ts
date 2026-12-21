import * as React from 'react'

import {
  useMonitorSocket,
  type ConnectionState,
} from '@/hooks/use-monitor-socket'
import {
  fetchHistory,
  fetchServer,
  isAuthError,
  isForbiddenError,
} from '@/lib/api'
import { sampleToHistoryPoint } from '@/lib/protocol'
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
  const [serverReloadTick, setServerReloadTick] = React.useState(0)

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
  const historySeqRef = React.useRef(0)
  const hoursRef = React.useRef(hours)
  const historyTickRef = React.useRef(historyReloadTick)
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
    onAuthErrorRef.current = onAuthError
  }, [onAuthError])

  React.useEffect(() => {
    onForbiddenErrorRef.current = onForbiddenError
  }, [onForbiddenError])

  // 拉取节点详情（仅在异步响应后更新状态，避免 effect 内同步 setState）
  React.useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const seq = ++serverSeqRef.current
    fetchServer(id, { signal: controller.signal })
      .then((data) => {
        if (seq !== serverSeqRef.current || controller.signal.aborted) return
        setServer((prev) => {
          let next =
            prev && prev.id === data.id ? mergeServerSnapshot(prev, data) : data
          if (pendingSamplesRef.current.length > 0) {
            for (const sample of pendingSamplesRef.current) {
              const applied = applySampleIfNewer(next, sample)
              if (applied.changed) next = applied.server
            }
            pendingSamplesRef.current = []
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
        setServerError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (seq === serverSeqRef.current && !controller.signal.aborted) {
          setServerLoading(false)
        }
      })

    return () => {
      serverSeqRef.current += 1
      controller.abort()
    }
  }, [id, enabled, serverReloadTick])

  // 拉取历史曲线数据（以 requestKey + tick 派生加载态，切换范围无重复请求）
  React.useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const seq = ++historySeqRef.current
    const targetKey = `${id}:${hours}`
    const targetTick = historyReloadTick

    fetchHistory(id, hours, { signal: controller.signal })
      .then((rows) => {
        if (seq === historySeqRef.current && !controller.signal.aborted) {
          setHistoryState({
            key: targetKey,
            tick: targetTick,
            data: Array.isArray(rows) ? rows : [],
            fetchedAt: Date.now(),
            error: null,
          })
        }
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
        setHistoryState((prev) => ({
          key: targetKey,
          tick: targetTick,
          data: prev.key === targetKey ? prev.data : [],
          fetchedAt: prev.key === targetKey ? prev.fetchedAt : null,
          error: err instanceof Error ? err.message : String(err),
        }))
      })

    return () => {
      historySeqRef.current += 1
      controller.abort()
    }
  }, [id, hours, enabled, historyReloadTick])

  const handleFlush = React.useCallback(
    (batches: WsBatchUpdate[]) => {
      const relevantSamples = batches.flatMap((msg) =>
        msg.updates
          .filter((u) => !u.serverId || u.serverId === id)
          .flatMap((u) => u.samples)
      )
      if (relevantSamples.length === 0) return

      setServer((prev) => {
        if (!prev) {
          // HTTP 快照尚未返回，先缓存最新 20 条样本，待快照返回后补齐
          pendingSamplesRef.current = [
            ...pendingSamplesRef.current,
            ...relevantSamples,
          ].slice(-20)
          return prev
        }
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
            const latestNewTs = Math.max(...addedPoints.map((p) => p.timestamp))
            const cutoff = latestNewTs - windowMs
            const byTs = new Map<number, HistoryPoint>()
            for (const row of prev.data) {
              if (row.timestamp >= cutoff) byTs.set(row.timestamp, row)
            }
            for (const pt of addedPoints) {
              if (pt.timestamp >= cutoff) {
                const existing = byTs.get(pt.timestamp)
                byTs.set(pt.timestamp, existing ? { ...existing, ...pt } : pt)
              }
            }
            return {
              ...prev,
              data: Array.from(byTs.values()).sort(
                (a, b) => a.timestamp - b.timestamp
              ),
              fetchedAt: Date.now(),
            }
          })
        }
      }
    },
    [id]
  )

  const handleResume = React.useCallback(() => {
    const seqS = ++serverSeqRef.current
    fetchServer(id)
      .then((data) => {
        if (seqS === serverSeqRef.current) {
          setServer((prev) =>
            prev && prev.id === data.id ? mergeServerSnapshot(prev, data) : data
          )
          setServerError(null)
        }
      })
      .catch((err: unknown) => {
        if (isAuthError(err)) onAuthErrorRef.current?.()
        else if (isForbiddenError(err)) onForbiddenErrorRef.current?.()
      })

    const currentHours = hoursRef.current
    const currentKey = `${id}:${currentHours}`
    const currentTick = historyTickRef.current
    const seqH = ++historySeqRef.current
    fetchHistory(id, currentHours)
      .then((rows) => {
        if (seqH === historySeqRef.current) {
          setHistoryState({
            key: currentKey,
            tick: currentTick,
            data: Array.isArray(rows) ? rows : [],
            fetchedAt: Date.now(),
            error: null,
          })
        }
      })
      .catch(() => undefined)
  }, [id])

  const { connection, reconnect } = useMonitorSocket({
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
    setServerReloadTick((n) => n + 1)
  }, [])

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
    connection: connection as ConnectionState,
    reconnect,
    retryServer,
    retryHistory,
  }
}
