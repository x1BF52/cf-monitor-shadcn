import * as React from 'react'

import { fetchHistory, fetchServer, wsUrl } from '@/lib/api'
import {
  applySampleIfNewer,
  mergeServerSnapshot,
  parseWsBatchUpdate,
} from '@/lib/server-sync'
import type { HistoryPoint, Server } from '@/lib/types'

export function useServerDetail(id: string | undefined, initialHours = 1) {
  const [server, setServer] = React.useState<Server | null>(null)
  const [serverLoading, setServerLoading] = React.useState(true)
  const [serverError, setServerError] = React.useState<string | null>(null)

  const [history, setHistory] = React.useState<HistoryPoint[]>([])
  const [historyLoading, setHistoryLoading] = React.useState(true)
  const [historyError, setHistoryError] = React.useState<string | null>(null)
  const [historyFetchedAt, setHistoryFetchedAt] = React.useState<number | null>(
    null
  )

  const [hours, setHours] = React.useState(initialHours)
  const serverSeqRef = React.useRef(0)
  const serverAbortRef = React.useRef<AbortController | null>(null)
  const historySeqRef = React.useRef(0)
  const historyAbortRef = React.useRef<AbortController | null>(null)
  const refreshServerRef = React.useRef<() => Promise<void>>(async () => {})
  const refreshHistoryRef = React.useRef<
    (opts?: { clearBeforeFetch?: boolean }) => Promise<void>
  >(async () => {})

  const refreshServer = React.useCallback(async () => {
    if (!id) return
    serverAbortRef.current?.abort()
    const controller = new AbortController()
    serverAbortRef.current = controller
    const seq = ++serverSeqRef.current
    try {
      const data = await fetchServer(id, { signal: controller.signal })
      if (seq === serverSeqRef.current && !controller.signal.aborted) {
        setServer((prev) =>
          prev && prev.id === data.id ? mergeServerSnapshot(prev, data) : data
        )
        setServerError(null)
      }
    } catch (err) {
      if (
        seq === serverSeqRef.current &&
        !controller.signal.aborted &&
        !(err instanceof Error && err.name === 'AbortError')
      ) {
        setServerError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      if (seq === serverSeqRef.current && !controller.signal.aborted) {
        setServerLoading(false)
      }
    }
  }, [id])

  const refreshHistory = React.useCallback(
    async (opts?: { clearBeforeFetch?: boolean }) => {
      if (!id) return
      historyAbortRef.current?.abort()
      const controller = new AbortController()
      historyAbortRef.current = controller
      const seq = ++historySeqRef.current

      if (opts?.clearBeforeFetch) {
        setHistory([])
      }
      setHistoryLoading(true)
      try {
        const rows = await fetchHistory(id, hours, {
          signal: controller.signal,
        })
        if (seq === historySeqRef.current && !controller.signal.aborted) {
          setHistory(Array.isArray(rows) ? rows : [])
          setHistoryError(null)
          setHistoryFetchedAt(Date.now())
        }
      } catch (err) {
        if (
          seq === historySeqRef.current &&
          !controller.signal.aborted &&
          !(err instanceof Error && err.name === 'AbortError')
        ) {
          setHistoryError(err instanceof Error ? err.message : String(err))
        }
      } finally {
        if (seq === historySeqRef.current && !controller.signal.aborted) {
          setHistoryLoading(false)
        }
      }
    },
    [id, hours]
  )

  React.useEffect(() => {
    refreshServerRef.current = refreshServer
  }, [refreshServer])

  React.useEffect(() => {
    refreshHistoryRef.current = refreshHistory
  }, [refreshHistory])

  // 切换节点时重置详情状态和时间范围
  React.useEffect(() => {
    if (!id) return
    setHours(initialHours)
    setServer(null)
    setServerError(null)
    setServerLoading(true)
    refreshServer()
    return () => {
      serverSeqRef.current += 1
      serverAbortRef.current?.abort()
    }
  }, [id, initialHours, refreshServer])

  // 节点或时间范围变化时拉取历史（立即清空旧范围数据避免断线错配）
  React.useEffect(() => {
    if (!id) return
    refreshHistory({ clearBeforeFetch: true })
    return () => {
      historySeqRef.current += 1
      historyAbortRef.current?.abort()
    }
  }, [id, hours, refreshHistory])

  // 单服务器实时订阅
  React.useEffect(() => {
    if (!id) return
    let ws: WebSocket | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let closed = false

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    const cleanupWs = () => {
      clearTimer()
      closed = true
      if (ws) {
        const current = ws
        ws = null
        try {
          current.close()
        } catch {
          /* noop */
        }
      }
    }

    const connect = () => {
      if (document.hidden) return
      clearTimer()
      if (
        ws &&
        (ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING)
      ) {
        return
      }
      closed = false
      const socket = new WebSocket(
        wsUrl(`/api/ws?subscribe=${encodeURIComponent(id)}`)
      )
      ws = socket
      socket.onmessage = (ev) => {
        if (ws !== socket) return
        let raw: unknown
        try {
          raw = JSON.parse(String(ev.data))
        } catch {
          return
        }
        const msg = parseWsBatchUpdate(raw)
        if (!msg) return
        const relevantSamples = msg.updates
          .filter((u) => !u.serverId || u.serverId === id)
          .flatMap((u) => u.samples)
        if (relevantSamples.length === 0) return

        const now = Date.now()
        setServer((prev) => {
          if (!prev) return prev
          let next = prev
          let changed = false
          for (const sample of relevantSamples) {
            const applied = applySampleIfNewer(next, sample, now)
            if (applied.changed) {
              next = applied.server
              changed = true
            }
          }
          return changed ? next : prev
        })
      }
      socket.onclose = () => {
        if (ws !== socket) return
        ws = null
        if (closed || document.hidden) return
        timer = setTimeout(connect, 5000)
      }
      socket.onerror = () => {
        if (ws !== socket) return
        try {
          socket.close()
        } catch {
          /* noop */
        }
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        cleanupWs()
      } else {
        refreshServerRef.current()
        refreshHistoryRef.current({ clearBeforeFetch: false })
        connect()
      }
    }

    connect()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cleanupWs()
    }
  }, [id])

  return {
    server,
    serverLoading,
    serverError,
    history,
    historyLoading,
    historyError,
    historyFetchedAt,
    hours,
    setHours,
    retryServer: refreshServer,
    retryHistory: () => refreshHistory({ clearBeforeFetch: false }),
  }
}
