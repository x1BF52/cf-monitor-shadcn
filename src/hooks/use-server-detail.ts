import * as React from 'react'

import { fetchHistory, fetchServer, wsUrl } from '@/lib/api'
import type { HistoryPoint, Server, WsBatchUpdate } from '@/lib/types'

export function useServerDetail(id: string | undefined, initialHours = 1) {
  const [server, setServer] = React.useState<Server | null>(null)
  const [history, setHistory] = React.useState<HistoryPoint[]>([])
  const [hours, setHours] = React.useState(initialHours)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const requestIdRef = React.useRef(0)

  const refreshServer = React.useCallback(async () => {
    if (!id) return
    const reqId = ++requestIdRef.current
    try {
      const data = await fetchServer(id)
      if (reqId === requestIdRef.current) {
        setServer(data)
        setError(null)
      }
    } catch (err) {
      if (reqId === requestIdRef.current) {
        setError((err as Error).message)
      }
    }
  }, [id])

  React.useEffect(() => {
    if (!id) return
    setServer(null)
    setError(null)
    refreshServer()
    return () => {
      requestIdRef.current += 1
    }
  }, [id, refreshServer])

  React.useEffect(() => {
    if (!id) return
    let cancelled = false
    setLoading(true)
    fetchHistory(id, hours)
      .then((rows) => {
        if (!cancelled) {
          setHistory(rows)
          setError(null)
        }
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id, hours])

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
        let msg: WsBatchUpdate
        try {
          msg = JSON.parse(ev.data as string) as WsBatchUpdate
        } catch {
          return
        }
        if (msg.type !== 'batchUpdate') return
        const mergedPatch: Partial<Server> = {}
        let latestTs: number | undefined
        let hasPatch = false
        for (const update of msg.updates) {
          if (update.serverId && update.serverId !== id) continue
          for (const sample of update.samples || []) {
            const patch = sample.data || sample.payload || sample.metrics || {}
            Object.assign(mergedPatch, patch)
            latestTs = sample.ts || Date.now()
            hasPatch = true
          }
        }
        if (!hasPatch) return
        setServer((prev) =>
          prev
            ? {
                ...prev,
                ...mergedPatch,
                last_updated: latestTs || Date.now(),
              }
            : prev
        )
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
        refreshServer()
        connect()
      }
    }

    connect()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cleanupWs()
    }
  }, [id, refreshServer])

  return { server, history, hours, setHours, loading, error, refreshServer }
}
