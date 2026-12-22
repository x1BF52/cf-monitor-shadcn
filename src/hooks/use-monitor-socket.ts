import * as React from 'react'

import { wsUrl } from '@/lib/api'
import { parseWsBatchUpdate } from '@/lib/server-sync'
import type { WsBatchUpdate } from '@/lib/types'

export type ConnectionState = 'connecting' | 'connected' | 'paused' | 'disconnected'

const BASE_RETRY_MS = 3_000
const MAX_RETRY_MS = 30_000
const FLUSH_INTERVAL_MS = 1_000

interface UseMonitorSocketOptions {
  /** WebSocket 路径，如 `/api/ws?subscribe=all` */
  path: string
  /** 是否允许建立连接（私有站未登录、列表为空时传 false） */
  enabled: boolean
  /** 建连成功后可选发送的订阅消息工厂 */
  buildSubscribePayload?: () => unknown | null
  /** 连接最大持续分钟数（0 表示不限） */
  timeoutMinutes?: number
  /** 经 1 秒批处理节流合并后的 batchUpdate 回调 */
  onFlush: (batches: WsBatchUpdate[]) => void
  /** 页面从后台切回前台时的恢复回调（通常用于静默拉取最新 HTTP 快照） */
  onResume?: () => void
}

export function useMonitorSocket({
  path,
  enabled,
  buildSubscribePayload,
  timeoutMinutes = 0,
  onFlush,
  onResume,
}: UseMonitorSocketOptions) {
  const [connection, setConnection] = React.useState<ConnectionState>(
    enabled ? 'connecting' : 'disconnected'
  )
  const [pausedAt, setPausedAt] = React.useState<number | null>(null)

  const enabledRef = React.useRef(enabled)
  const timeoutMinutesRef = React.useRef(timeoutMinutes)
  const buildSubscribeRef = React.useRef(buildSubscribePayload)
  const onFlushRef = React.useRef(onFlush)
  const onResumeRef = React.useRef(onResume)
  const connectRef = React.useRef<() => void>(() => {})
  const disconnectRef = React.useRef<() => void>(() => {})
  const rescheduleTimeoutRef = React.useRef<() => void>(() => {})

  React.useEffect(() => {
    enabledRef.current = enabled
    if (enabled) {
      connectRef.current()
    } else {
      disconnectRef.current()
    }
  }, [enabled])

  React.useEffect(() => {
    timeoutMinutesRef.current = timeoutMinutes
    rescheduleTimeoutRef.current()
  }, [timeoutMinutes])

  React.useEffect(() => {
    buildSubscribeRef.current = buildSubscribePayload
  }, [buildSubscribePayload])

  React.useEffect(() => {
    onFlushRef.current = onFlush
  }, [onFlush])

  React.useEffect(() => {
    onResumeRef.current = onResume
  }, [onResume])

  React.useEffect(() => {
    let ws: WebSocket | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null
    let flushTimer: ReturnType<typeof setTimeout> | null = null
    let pendingBatches: WsBatchUpdate[] = []
    let lastFlushAt = 0
    let closedByUs = false
    let retryAttempt = 0

    const clearReconnect = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
    }

    const clearTimeoutTimer = () => {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer)
        timeoutTimer = null
      }
    }

    const clearFlushTimer = () => {
      if (flushTimer) {
        clearTimeout(flushTimer)
        flushTimer = null
      }
    }

    const flushPending = () => {
      clearFlushTimer()
      if (pendingBatches.length === 0) return
      const batches = pendingBatches
      pendingBatches = []
      lastFlushAt = Date.now()
      onFlushRef.current(batches)
    }

    const enqueueBatch = (batch: WsBatchUpdate) => {
      pendingBatches.push(batch)
      const elapsed = Date.now() - lastFlushAt
      if (elapsed >= FLUSH_INTERVAL_MS) {
        flushPending()
      } else if (!flushTimer) {
        flushTimer = setTimeout(flushPending, FLUSH_INTERVAL_MS - elapsed)
      }
    }

    const scheduleDisconnectTimeout = (socket: WebSocket) => {
      clearTimeoutTimer()
      const minutes = timeoutMinutesRef.current
      if (minutes > 0) {
        timeoutTimer = setTimeout(() => {
          if (ws === socket) {
            flushPending()
            cleanupWs('paused')
          }
        }, minutes * 60_000)
      }
    }

    const cleanupWs = (nextState: ConnectionState = 'disconnected') => {
      clearReconnect()
      clearTimeoutTimer()
      clearFlushTimer()
      pendingBatches = []
      if (ws) {
        const current = ws
        ws = null
        closedByUs = true
        try {
          current.close()
        } catch {
          /* noop */
        }
      }
      setConnection(nextState)
      setPausedAt(nextState === 'paused' ? Date.now() : null)
    }

    const connect = () => {
      if (!enabledRef.current || document.hidden) return
      clearReconnect()
      if (
        ws &&
        (ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING)
      ) {
        return
      }
      closedByUs = false
      setConnection('connecting')
      setPausedAt(null)
      const socket = new WebSocket(wsUrl(path))
      ws = socket
      socket.onopen = () => {
        if (ws !== socket) {
          try {
            socket.close()
          } catch {
            /* noop */
          }
          return
        }
        retryAttempt = 0
        setConnection('connected')
        const payload = buildSubscribeRef.current?.()
        if (payload !== null && payload !== undefined) {
          try {
            socket.send(JSON.stringify(payload))
          } catch {
            /* noop */
          }
        }
        scheduleDisconnectTimeout(socket)
      }
      socket.onmessage = (ev) => {
        if (ws !== socket) return
        let raw: unknown
        try {
          raw = JSON.parse(String(ev.data))
        } catch {
          return
        }
        const msg = parseWsBatchUpdate(raw)
        if (!msg || msg.updates.length === 0) return
        enqueueBatch(msg)
      }
      socket.onclose = () => {
        if (ws !== socket) return
        flushPending()
        ws = null
        clearTimeoutTimer()
        setConnection('disconnected')
        if (closedByUs || document.hidden || !enabledRef.current) return
        const backoff = Math.min(
          MAX_RETRY_MS,
          BASE_RETRY_MS * Math.pow(2, retryAttempt)
        )
        const jitter = Math.floor(Math.random() * 1000)
        retryAttempt += 1
        reconnectTimer = setTimeout(connect, backoff + jitter)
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

    connectRef.current = connect
    disconnectRef.current = () => cleanupWs('disconnected')
    rescheduleTimeoutRef.current = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        scheduleDisconnectTimeout(ws)
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        flushPending()
        cleanupWs('disconnected')
      } else if (enabledRef.current) {
        onResumeRef.current?.()
        connect()
      }
    }

    if (enabledRef.current) {
      connect()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cleanupWs('disconnected')
    }
  }, [path])

  const reconnect = React.useCallback(() => {
    if (!enabledRef.current) return
    onResumeRef.current?.()
    connectRef.current()
  }, [])

  return { connection, pausedAt, reconnect }
}
