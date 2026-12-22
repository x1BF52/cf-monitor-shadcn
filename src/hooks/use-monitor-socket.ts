import * as React from 'react'

import { wsUrl } from '@/lib/api'
import {
  shouldRecoverSilentSocket,
  WS_SILENCE_CHECK_MS,
} from '@/lib/monitor-recovery'
import { parseWsBatchUpdate } from '@/lib/server-sync'
import type { WsBatchUpdate } from '@/lib/types'

export type ConnectionState = 'connecting' | 'connected' | 'paused' | 'disconnected'
export type ResumeReason = 'visibility' | 'manual' | 'reconnect'

const BASE_RETRY_MS = 3_000
const MAX_RETRY_MS = 30_000
const FLUSH_INTERVAL_MS = 1_000

interface UseMonitorSocketOptions {
  /** WebSocket 路径，如 `/api/ws?subscribe=all` */
  path: string
  /** 是否允许建立连接（私有站未登录、列表为空时传 false） */
  enabled: boolean
  /** 当前观察范围内最新的真实节点上报时间，用于限制静默恢复 */
  latestReportAt?: number
  /** 建连成功后可选发送的订阅消息工厂 */
  buildSubscribePayload?: () => unknown | null
  /** 连接最大持续分钟数（0 表示不限） */
  timeoutMinutes?: number
  /** 经 1 秒批处理节流合并后的 batchUpdate 回调 */
  onFlush: (batches: WsBatchUpdate[]) => void
  /** 恢复同步回调（切回前台、手动重连、异常断线自动重连成功时触发） */
  onResume?: (reason: ResumeReason) => void
}

export function useMonitorSocket({
  path,
  enabled,
  latestReportAt = 0,
  buildSubscribePayload,
  timeoutMinutes = 0,
  onFlush,
  onResume,
}: UseMonitorSocketOptions) {
  const [connection, setConnection] = React.useState<ConnectionState>(
    enabled ? 'connecting' : 'disconnected'
  )
  // 主动暂停或本地异常断连时冻结观察时钟，防止把本地失联误判为全站服务器离线
  const [frozenAt, setFrozenAt] = React.useState<number | null>(null)

  const enabledRef = React.useRef(enabled)
  const latestReportAtRef = React.useRef(latestReportAt)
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
    latestReportAtRef.current = latestReportAt
  }, [latestReportAt])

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
    let needsRecoverySync = false

    // 静默恢复只消耗尚未检查过的真实上报时间，避免同一旧快照反复重连或读 D1
    let openedAt = 0
    let lastFrameAt = 0
    let recoveredThrough = 0
    let silenceTimer: ReturnType<typeof setInterval> | null = null

    const clearSilenceTimer = () => {
      if (silenceTimer !== null) {
        clearInterval(silenceTimer)
        silenceTimer = null
      }
    }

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

    const scheduleDisconnectTimeout = () => {
      clearTimeoutTimer()
      const minutes = timeoutMinutesRef.current

      if (minutes > 0) {
        timeoutTimer = setTimeout(() => {
          timeoutTimer = null

          if (!enabledRef.current || document.hidden) return

          needsRecoverySync = false
          flushPending()
          cleanupWs('paused', true)
        }, minutes * 60_000)
      }
    }

    const cleanupWs = (
      nextState: ConnectionState = 'disconnected',
      freezeClock = false
    ) => {
      clearReconnect()
      clearTimeoutTimer()
      clearFlushTimer()
      clearSilenceTimer()
      openedAt = 0
      lastFrameAt = 0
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
      if (freezeClock) {
        setFrozenAt((prev) => prev ?? Date.now())
      } else {
        setFrozenAt(null)
      }
    }

    const checkSocketSilence = () => {
      const socket = ws

      if (
        !socket ||
        socket.readyState !== WebSocket.OPEN ||
        !enabledRef.current ||
        document.hidden
      ) {
        return
      }

      const now = Date.now()
      const latest = latestReportAtRef.current

      if (
        !shouldRecoverSilentSocket({
          now,
          openedAt,
          lastFrameAt,
          latestReportAt: latest,
          recoveredThrough,
        })
      ) {
        return
      }

      recoveredThrough = latest
      flushPending()
      clearSilenceTimer()

      ws = null
      openedAt = 0
      lastFrameAt = 0
      needsRecoverySync = true

      setFrozenAt((prev) => prev ?? now)

      try {
        socket.close()
      } catch {
        /* noop */
      }

      // 保留原 timeoutTimer，遵守后台设置的最大连接持续时间
      connect()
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
        const wasRecovering = needsRecoverySync
        needsRecoverySync = false
        retryAttempt = 0

        openedAt = Date.now()
        lastFrameAt = openedAt

        clearSilenceTimer()
        silenceTimer = setInterval(checkSocketSilence, WS_SILENCE_CHECK_MS)

        setConnection('connected')
        setFrozenAt(null)
        const payload = buildSubscribeRef.current?.()
        if (payload !== null && payload !== undefined) {
          try {
            socket.send(JSON.stringify(payload))
          } catch {
            /* noop */
          }
        }
        if (wasRecovering) {
          onResumeRef.current?.('reconnect')
        }
        if (timeoutTimer === null) {
          scheduleDisconnectTimeout()
        }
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

        const hasValidFrame = msg.updates.some(
          (update) =>
            Boolean(update.serverId) &&
            update.samples.some((sample) => {
              const payload = sample.data ?? sample.payload ?? sample.metrics
              return (
                payload !== undefined &&
                Object.keys(payload).some((key) => key !== 'timestamp')
              )
            })
        )
        if (hasValidFrame) {
          lastFrameAt = Date.now()
        }

        enqueueBatch(msg)
      }
      socket.onclose = () => {
        if (ws !== socket) return
        flushPending()
        clearSilenceTimer()
        openedAt = 0
        lastFrameAt = 0
        ws = null
        clearTimeoutTimer()
        setConnection('disconnected')
        if (closedByUs || document.hidden || !enabledRef.current) return
        // 本地异常断连：冻结观察时钟，并在后续自动重连成功后补偿 HTTP 快照
        needsRecoverySync = true
        setFrozenAt((prev) => prev ?? Date.now())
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
    disconnectRef.current = () => {
      needsRecoverySync = false
      cleanupWs('disconnected', false)
    }
    rescheduleTimeoutRef.current = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        scheduleDisconnectTimeout()
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        flushPending()
        cleanupWs('disconnected', true)
      } else if (enabledRef.current) {
        needsRecoverySync = false
        onResumeRef.current?.('visibility')
        connect()
      }
    }

    if (enabledRef.current) {
      connect()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cleanupWs('disconnected', false)
    }
  }, [path])

  const reconnect = React.useCallback(() => {
    if (!enabledRef.current) return
    onResumeRef.current?.('manual')
    connectRef.current()
  }, [])

  return { connection, frozenAt, reconnect }
}
