import * as React from 'react'

import { fetchServers, wsUrl } from '@/lib/api'
import {
  applySampleIfNewer,
  mergeServerListSnapshot,
  parseWsBatchUpdate,
} from '@/lib/server-sync'
import type { Server, ServersStats, SysConfig } from '@/lib/types'

export type ConnectionState = 'connecting' | 'connected' | 'paused' | 'disconnected'

const BASE_RETRY_MS = 3_000
const MAX_RETRY_MS = 30_000

export function useServers(
  wsTimeoutMinutes = 0,
  onSysConfig?: (cfg: SysConfig | undefined) => void
) {
  const [servers, setServers] = React.useState<Server[]>([])
  const [stats, setStats] = React.useState<ServersStats | null>(null)
  const [sysConfig, setSysConfig] = React.useState<SysConfig | undefined>()
  const [regionStats, setRegionStats] = React.useState<Record<string, number>>(
    {}
  )
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [connection, setConnection] =
    React.useState<ConnectionState>('connecting')
  const [lastSyncAt, setLastSyncAt] = React.useState<number | null>(null)

  const serversRef = React.useRef<Server[]>([])
  const timeoutMinutesRef = React.useRef(wsTimeoutMinutes)
  const connectRef = React.useRef<() => void>(() => {})
  const disconnectRef = React.useRef<() => void>(() => {})
  const rescheduleTimeoutRef = React.useRef<() => void>(() => {})
  const loadSeqRef = React.useRef(0)
  const loadAbortRef = React.useRef<AbortController | null>(null)
  const onSysConfigRef = React.useRef(onSysConfig)

  React.useEffect(() => {
    onSysConfigRef.current = onSysConfig
  }, [onSysConfig])

  React.useEffect(() => {
    serversRef.current = servers
  }, [servers])

  React.useEffect(() => {
    timeoutMinutesRef.current = wsTimeoutMinutes
    rescheduleTimeoutRef.current()
  }, [wsTimeoutMinutes])

  const load = React.useCallback(async () => {
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    const seq = ++loadSeqRef.current

    const data = await fetchServers({ signal: controller.signal })
    if (seq !== loadSeqRef.current || controller.signal.aborted) {
      return data
    }
    setServers((prev) => mergeServerListSnapshot(prev, data.servers))
    setStats(data.stats)
    setSysConfig(data.sysConfig)
    onSysConfigRef.current?.(data.sysConfig)
    setRegionStats(data.regionStats || {})
    setError(null)
    setLastSyncAt(Date.now())
    return data
  }, [])

  React.useEffect(() => {
    let cancelled = false
    load()
      .catch((e: unknown) => {
        if (!cancelled && !(e instanceof Error && e.name === 'AbortError')) {
          setError(e instanceof Error ? e.message : String(e))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      loadAbortRef.current?.abort()
    }
  }, [load])

  React.useEffect(() => {
    let ws: WebSocket | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null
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

    const scheduleDisconnectTimeout = (socket: WebSocket) => {
      clearTimeoutTimer()
      const minutes = timeoutMinutesRef.current
      if (minutes > 0) {
        timeoutTimer = setTimeout(() => {
          if (ws === socket) {
            cleanupWs('paused')
          }
        }, minutes * 60_000)
      }
    }

    const cleanupWs = (nextState: ConnectionState = 'disconnected') => {
      clearReconnect()
      clearTimeoutTimer()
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
    }

    const connect = () => {
      if (document.hidden) return
      clearReconnect()
      if (
        ws &&
        (ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING)
      ) {
        return
      }
      const ids = serversRef.current.map((s) => s.id)
      // 节点列表为空时主动清理连接，不卡在 connecting 状态
      if (ids.length === 0) {
        cleanupWs('disconnected')
        return
      }
      closedByUs = false
      setConnection('connecting')
      const socket = new WebSocket(wsUrl('/api/ws?subscribe=all'))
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
        socket.send(JSON.stringify({ type: 'subscribe', scope: 'all', ids }))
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

        const now = Date.now()
        let anyApplied = false
        setServers((prev) => {
          const map = new Map(prev.map((s) => [s.id, s]))
          let changed = false
          for (const update of msg.updates) {
            if (!update.serverId) continue
            for (const sample of update.samples) {
              const current = map.get(update.serverId)
              if (!current) continue
              const applied = applySampleIfNewer(current, sample)
              if (applied.changed) {
                map.set(update.serverId, applied.server)
                changed = true
                anyApplied = true
              }
            }
          }
          return changed ? prev.map((s) => map.get(s.id) ?? s) : prev
        })
        if (anyApplied) {
          setLastSyncAt(now)
        }
      }
      socket.onclose = () => {
        if (ws !== socket) return
        ws = null
        clearTimeoutTimer()
        setConnection('disconnected')
        if (closedByUs || document.hidden) return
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
        cleanupWs('disconnected')
      } else {
        load().catch(() => undefined)
        connect()
      }
    }

    connect()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cleanupWs('disconnected')
    }
  }, [load])

  // 列表就绪后建立实时连接；列表清空时主动释放连接
  React.useEffect(() => {
    if (servers.length > 0) {
      connectRef.current()
    } else if (!loading) {
      disconnectRef.current()
    }
  }, [servers.length, loading])

  const reconnect = React.useCallback(() => {
    load().catch(() => undefined)
    connectRef.current()
  }, [load])

  return {
    servers,
    stats,
    sysConfig,
    regionStats,
    loading,
    error,
    connection,
    lastSyncAt,
    reload: load,
    reconnect,
  }
}
