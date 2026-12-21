import * as React from 'react'

import {
  useMonitorSocket,
  type ConnectionState,
} from '@/hooks/use-monitor-socket'
import { fetchServers, isAuthError, isForbiddenError } from '@/lib/api'
import {
  applySampleIfNewer,
  mergeServerListSnapshot,
} from '@/lib/server-sync'
import type {
  Server,
  ServersStats,
  SysConfig,
  WsBatchUpdate,
} from '@/lib/types'

export type { ConnectionState }

interface UseServersOptions {
  wsTimeoutMinutes?: number
  enabled?: boolean
  onSysConfig?: (cfg: SysConfig | undefined) => void
  onAuthError?: () => void
  onForbiddenError?: () => void
}

export function useServers({
  wsTimeoutMinutes = 0,
  enabled = true,
  onSysConfig,
  onAuthError,
  onForbiddenError,
}: UseServersOptions = {}) {
  const [servers, setServers] = React.useState<Server[]>([])
  const [stats, setStats] = React.useState<ServersStats | null>(null)
  const [sysConfig, setSysConfig] = React.useState<SysConfig | undefined>()
  const [regionStats, setRegionStats] = React.useState<Record<string, number>>(
    {}
  )
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [lastSyncAt, setLastSyncAt] = React.useState<number | null>(null)

  const serversRef = React.useRef<Server[]>([])
  const loadSeqRef = React.useRef(0)
  const loadAbortRef = React.useRef<AbortController | null>(null)
  const onSysConfigRef = React.useRef(onSysConfig)
  const onAuthErrorRef = React.useRef(onAuthError)
  const onForbiddenErrorRef = React.useRef(onForbiddenError)

  React.useEffect(() => {
    onSysConfigRef.current = onSysConfig
  }, [onSysConfig])

  React.useEffect(() => {
    onAuthErrorRef.current = onAuthError
  }, [onAuthError])

  React.useEffect(() => {
    onForbiddenErrorRef.current = onForbiddenError
  }, [onForbiddenError])

  React.useEffect(() => {
    serversRef.current = servers
  }, [servers])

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
    if (!enabled) return
    let cancelled = false
    load()
      .catch((e: unknown) => {
        if (cancelled || (e instanceof Error && e.name === 'AbortError')) return
        if (isAuthError(e)) {
          onAuthErrorRef.current?.()
          return
        }
        if (isForbiddenError(e)) {
          onForbiddenErrorRef.current?.()
          return
        }
        setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      loadAbortRef.current?.abort()
    }
  }, [enabled, load])

  const handleFlush = React.useCallback((batches: WsBatchUpdate[]) => {
    const now = Date.now()
    let anyApplied = false
    setServers((prev) => {
      const map = new Map(prev.map((s) => [s.id, s]))
      let changed = false
      for (const msg of batches) {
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
      }
      return changed ? prev.map((s) => map.get(s.id) ?? s) : prev
    })
    if (anyApplied) {
      setLastSyncAt(now)
    }
  }, [])

  const handleResume = React.useCallback(() => {
    load().catch((e: unknown) => {
      if (isAuthError(e)) onAuthErrorRef.current?.()
      else if (isForbiddenError(e)) onForbiddenErrorRef.current?.()
    })
  }, [load])

  const buildSubscribePayload = React.useCallback(() => {
    const ids = serversRef.current.map((s) => s.id)
    if (ids.length === 0) return null
    return { type: 'subscribe', scope: 'all', ids }
  }, [])

  const { connection, reconnect } = useMonitorSocket({
    path: '/api/ws?subscribe=all',
    enabled: enabled && servers.length > 0,
    timeoutMinutes: wsTimeoutMinutes,
    buildSubscribePayload,
    onFlush: handleFlush,
    onResume: handleResume,
  })

  return {
    servers,
    stats,
    sysConfig,
    regionStats,
    loading: enabled ? loading : false,
    error,
    connection,
    lastSyncAt,
    reload: load,
    reconnect,
  }
}
