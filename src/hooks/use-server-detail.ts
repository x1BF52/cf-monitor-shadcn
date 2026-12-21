import * as React from 'react'

import { fetchHistory, fetchServer, wsUrl } from '@/lib/api'
import {
  applySampleIfNewer,
  mergeServerSnapshot,
  parseWsBatchUpdate,
} from '@/lib/server-sync'
import type { HistoryPoint, Server } from '@/lib/types'

interface HistorySnapshot {
  key: string
  tick: number
  data: HistoryPoint[]
  fetchedAt: number | null
  error: string | null
}

// 注意：调用方应按 `key={id}` 挂载详情内容组件，让节点切换自然创建全新状态，
// 避免在 effect 中同步重置 state 触发重复历史请求。
export function useServerDetail(id: string, initialHours = 1) {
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

  React.useEffect(() => {
    hoursRef.current = hours
  }, [hours])

  React.useEffect(() => {
    historyTickRef.current = historyReloadTick
  }, [historyReloadTick])

  // 拉取节点详情（仅在异步响应后更新状态，避免 effect 内同步 setState）
  React.useEffect(() => {
    const controller = new AbortController()
    const seq = ++serverSeqRef.current
    fetchServer(id, { signal: controller.signal })
      .then((data) => {
        if (seq === serverSeqRef.current && !controller.signal.aborted) {
          setServer((prev) =>
            prev && prev.id === data.id ? mergeServerSnapshot(prev, data) : data
          )
          setServerError(null)
        }
      })
      .catch((err: unknown) => {
        if (
          seq === serverSeqRef.current &&
          !controller.signal.aborted &&
          !(err instanceof Error && err.name === 'AbortError')
        ) {
          setServerError(err instanceof Error ? err.message : String(err))
        }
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
  }, [id, serverReloadTick])

  // 拉取历史曲线数据（以 requestKey + tick 派生加载态，切换范围无重复请求）
  React.useEffect(() => {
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
          seq === historySeqRef.current &&
          !controller.signal.aborted &&
          !(err instanceof Error && err.name === 'AbortError')
        ) {
          setHistoryState((prev) => ({
            key: targetKey,
            tick: targetTick,
            data: prev.key === targetKey ? prev.data : [],
            fetchedAt: prev.key === targetKey ? prev.fetchedAt : null,
            error: err instanceof Error ? err.message : String(err),
          }))
        }
      })

    return () => {
      historySeqRef.current += 1
      controller.abort()
    }
  }, [id, hours, historyReloadTick])

  // 单服务器实时订阅
  React.useEffect(() => {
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
        // 切回前台时静默刷新详情与历史，不清空现有画面
        const seqS = ++serverSeqRef.current
        fetchServer(id)
          .then((data) => {
            if (seqS === serverSeqRef.current) {
              setServer((prev) =>
                prev && prev.id === data.id
                  ? mergeServerSnapshot(prev, data)
                  : data
              )
              setServerError(null)
            }
          })
          .catch(() => undefined)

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

  const historyMatchesKey = historyState.key === requestKey
  const history = historyMatchesKey ? historyState.data : []
  const historyError = historyMatchesKey ? historyState.error : null
  const historyFetchedAt = historyMatchesKey ? historyState.fetchedAt : null
  const historyLoading =
    !historyMatchesKey || historyState.tick !== historyReloadTick

  const retryServer = React.useCallback(() => {
    setServerLoading(true)
    setServerReloadTick((n) => n + 1)
  }, [])

  const retryHistory = React.useCallback(() => {
    setHistoryReloadTick((n) => n + 1)
  }, [])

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
    retryServer,
    retryHistory,
  }
}
