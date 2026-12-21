import * as React from 'react'

import { fetchServers, wsUrl } from '@/lib/api'
import type {
  Sample,
  Server,
  ServersStats,
  SysConfig,
  WsBatchUpdate,
} from '@/lib/types'

export type ConnectionState = 'connecting' | 'connected' | 'disconnected'

function applySample(server: Server, sample: Sample): Server {
  const patch = sample.data || sample.payload || sample.metrics || {}
  return { ...server, ...patch, last_updated: sample.ts || Date.now() }
}

export function useServers(wsTimeoutMinutes = 0) {
  const [servers, setServers] = React.useState<Server[]>([])
  const [stats, setStats] = React.useState<ServersStats | null>(null)
  const [sysConfig, setSysConfig] = React.useState<SysConfig | undefined>()
  const [regionStats, setRegionStats] = React.useState<Record<string, number>>(
    {}
  )
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [connection, setConnection] = React.useState<ConnectionState>('connecting')

  const serversRef = React.useRef<Server[]>([])
  const timeoutMinutesRef = React.useRef(wsTimeoutMinutes)
  const connectRef = React.useRef<() => void>(() => {})

  React.useEffect(() => {
    serversRef.current = servers
  }, [servers])

  React.useEffect(() => {
    timeoutMinutesRef.current = wsTimeoutMinutes
  }, [wsTimeoutMinutes])

  const load = React.useCallback(async () => {
    const data = await fetchServers()
    setServers(data.servers)
    setStats(data.stats)
    setSysConfig(data.sysConfig)
    setRegionStats(data.regionStats || {})
    setError(null)
    return data
  }, [])

  React.useEffect(() => {
    let cancelled = false
    load()
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [load])

  React.useEffect(() => {
    let ws: WebSocket | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null
    let closedByUs = false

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
          if (ws === socket) cleanupWs()
        }, minutes * 60_000)
      }
    }

    const cleanupWs = () => {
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
      setConnection('disconnected')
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
      if (ids.length === 0) {
        reconnectTimer = setTimeout(connect, 1000)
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
        setConnection('connected')
        socket.send(JSON.stringify({ type: 'subscribe', scope: 'all', ids }))
        scheduleDisconnectTimeout(socket)
      }
      socket.onmessage = (ev) => {
        if (ws !== socket) return
        let msg: WsBatchUpdate
        try {
          msg = JSON.parse(ev.data as string) as WsBatchUpdate
        } catch {
          return
        }
        if (msg.type !== 'batchUpdate') return
        setServers((prev) => {
          const map = new Map(prev.map((s) => [s.id, s]))
          let changed = false
          for (const update of msg.updates) {
            for (const sample of update.samples || []) {
              const current = map.get(update.serverId)
              if (current) {
                map.set(update.serverId, applySample(current, sample))
                changed = true
              }
            }
          }
          return changed ? prev.map((s) => map.get(s.id) || s) : prev
        })
      }
      socket.onclose = () => {
        if (ws !== socket) return
        ws = null
        clearTimeoutTimer()
        setConnection('disconnected')
        if (closedByUs || document.hidden) return
        reconnectTimer = setTimeout(connect, 5000)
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

    const onVisibility = () => {
      if (document.hidden) {
        cleanupWs()
      } else {
        load().catch(() => undefined)
        connect()
      }
    }

    connect()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cleanupWs()
    }
  }, [load])

  // 列表就绪后立即建立实时连接（不必等空列表的重试）
  React.useEffect(() => {
    if (servers.length > 0) connectRef.current()
  }, [servers.length])

  return {
    servers,
    stats,
    sysConfig,
    regionStats,
    loading,
    error,
    connection,
    reload: load,
  }
}
