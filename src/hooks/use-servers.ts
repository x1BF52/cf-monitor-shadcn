import * as React from 'react'

import {
  useMonitorSocket,
  type ConnectionState,
  type ResumeReason,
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

interface ServersSnapshotState {
  servers: Server[]
  lastSyncAt: number | null
}

export function useServers({
  wsTimeoutMinutes = 0,
  enabled = true,
  onSysConfig,
  onAuthError,
  onForbiddenError,
}: UseServersOptions = {}) {
  const [snapshot, setSnapshot] = React.useState<ServersSnapshotState>({
    servers: [],
    lastSyncAt: null,
  })
  const [stats, setStats] = React.useState<ServersStats | null>(null)
  const [sysConfig, setSysConfig] = React.useState<SysConfig | undefined>()
  const [regionStats, setRegionStats] = React.useState<Record<string, number>>(
    {}
  )
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const serversRef = React.useRef<Server[]>([])
  const lastHttpSyncAtRef = React.useRef(0)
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
    serversRef.current = snapshot.servers
  }, [snapshot.servers])

  const load = React.useCallback(async () => {
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    const seq = ++loadSeqRef.current

    const data = await fetchServers({ signal: controller.signal })
    if (seq !== loadSeqRef.current || controller.signal.aborted) {
      return data
    }
    const now = Date.now()
    lastHttpSyncAtRef.current = now
    setSnapshot((prev) => ({
      servers: mergeServerListSnapshot(prev.servers, data.servers),
      lastSyncAt: now,
    }))
    setStats(data.stats)
    setSysConfig(data.sysConfig)
    onSysConfigRef.current?.(data.sysConfig)
    setRegionStats(data.regionStats || {})
    setError(null)
    return data
  }, [])

  const runLoad = React.useCallback(
    (reportErrorOnNonEmpty: boolean) => {
      const seqBefore = loadSeqRef.current
      return load()
        .catch((e: unknown) => {
          if (e instanceof Error && e.name === 'AbortError') return
          if (isAuthError(e)) {
            onAuthErrorRef.current?.()
            return
          }
          if (isForbiddenError(e)) {
            onForbiddenErrorRef.current?.()
            return
          }
          if (reportErrorOnNonEmpty || serversRef.current.length === 0) {
            setError(e instanceof Error ? e.message : String(e))
          }
        })
        .finally(() => {
          if (loadSeqRef.current === seqBefore + 1) {
            setLoading(false)
          }
        })
    },
    [load]
  )

  React.useEffect(() => {
    if (!enabled) return
    void runLoad(false)
    return () => {
      loadSeqRef.current += 1
      loadAbortRef.current?.abort()
    }
  }, [enabled, runLoad])

  const handleFlush = React.useCallback((batches: WsBatchUpdate[]) => {
    const now = Date.now()
    setSnapshot((prev) => {
      const map = new Map(prev.servers.map((s) => [s.id, s]))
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
            }
          }
        }
      }
      if (!changed) return prev
      return {
        servers: prev.servers.map((s) => map.get(s.id) ?? s),
        lastSyncAt: now,
      }
    })
  }, [])

  // 频繁切标签页时 30 秒内免重复全量 HTTP 拉取（WS 会立刻接管实时更新）；异常断连恢复或手动重连始终补偿快照
  const handleResume = React.useCallback(
    (reason: ResumeReason) => {
      if (
        reason === 'visibility' &&
        serversRef.current.length > 0 &&
        Date.now() - lastHttpSyncAtRef.current < 30_000
      ) {
        return
      }
      void runLoad(false)
    },
    [runLoad]
  )

  const retryLoad = React.useCallback(() => {
    setLoading(true)
    setError(null)
    void runLoad(true)
  }, [runLoad])

  const buildSubscribePayload = React.useCallback(() => {
    const ids = serversRef.current.map((s) => s.id)
    if (ids.length === 0) return null
    return { type: 'subscribe', scope: 'all', ids }
  }, [])

  const { connection, frozenAt, reconnect } = useMonitorSocket({
    path: '/api/ws?subscribe=all',
    enabled: enabled && snapshot.servers.length > 0,
    timeoutMinutes: wsTimeoutMinutes,
    buildSubscribePayload,
    onFlush: handleFlush,
    onResume: handleResume,
  })

  return {
    servers: snapshot.servers,
    stats,
    sysConfig,
    regionStats,
    loading: enabled ? loading : false,
    error,
    connection,
    frozenAt,
    lastSyncAt: snapshot.lastSyncAt,
    reload: load,
    retryLoad,
    reconnect,
  }
}
