import * as React from 'react'
import { useSearchParams } from 'react-router-dom'

import { parseExpiryEndMs, parsePriceInfo, type ExchangeRates } from '@/lib/finance'
import {
  parseBootTimeMs,
  trafficLimitBytes,
  trafficUsedBytes,
  usedPercent,
} from '@/lib/format'
import type { Server } from '@/lib/types'

export type StatusFilter = 'all' | 'online' | 'offline'
export type SortField =
  | 'default'
  | 'name'
  | 'status'
  | 'cpu'
  | 'ram'
  | 'disk'
  | 'netIn'
  | 'netOut'
  | 'traffic'
  | 'price'
  | 'expire'
  | 'uptime'
export type SortDir = 'asc' | 'desc'

const VALID_STATUS = new Set<string>(['all', 'online', 'offline'])
const VALID_SORT_FIELDS = new Set<string>([
  'default',
  'name',
  'status',
  'cpu',
  'ram',
  'disk',
  'netIn',
  'netOut',
  'traffic',
  'price',
  'expire',
  'uptime',
])

function readStatus(raw: string | null): StatusFilter {
  return raw && VALID_STATUS.has(raw) ? (raw as StatusFilter) : 'all'
}

function readSortField(raw: string | null): SortField {
  return raw && VALID_SORT_FIELDS.has(raw) ? (raw as SortField) : 'default'
}

function readSortDir(raw: string | null): SortDir {
  return raw === 'asc' ? 'asc' : 'desc'
}

function numericValue(
  server: Server,
  field: SortField,
  onlineMap: Map<string, boolean>,
  rates: ExchangeRates
): number | null {
  switch (field) {
    case 'status':
      return onlineMap.get(server.id) ? 1 : 0
    case 'cpu':
      return typeof server.cpu === 'number' && Number.isFinite(server.cpu)
        ? server.cpu
        : null
    case 'ram':
      return server.ram_total ? usedPercent(server.ram_used, server.ram_total) : null
    case 'disk':
      return server.disk_total
        ? usedPercent(server.disk_used, server.disk_total)
        : null
    case 'netIn':
      return typeof server.net_in_speed === 'number' &&
        Number.isFinite(server.net_in_speed)
        ? server.net_in_speed
        : null
    case 'netOut':
      return typeof server.net_out_speed === 'number' &&
        Number.isFinite(server.net_out_speed)
        ? server.net_out_speed
        : null
    case 'traffic': {
      const limit = trafficLimitBytes(server.traffic_limit)
      const used = trafficUsedBytes(server)
      if (!limit) return used > 0 ? used : null
      return (used / limit) * 100
    }
    case 'price': {
      const parsed = parsePriceInfo(server.price, server.currency)
      if (!parsed.valid || !parsed.knownCurrency) return null
      if (parsed.currency === 'CNY') return parsed.amount
      const rate = rates[parsed.currency]
      return rate && rate > 0 ? parsed.amount / rate : null
    }
    case 'expire': {
      if (!server.expire_date) return null
      return parseExpiryEndMs(server.expire_date)
    }
    case 'uptime': {
      const bootMs = parseBootTimeMs(server.boot_time)
      return bootMs !== null ? -bootMs : null
    }
    default:
      return null
  }
}

export function sortServers(
  servers: Server[],
  sortBy: SortField,
  sortDir: SortDir,
  onlineMap: Map<string, boolean>,
  rates: ExchangeRates
): Server[] {
  const baseCompare = (a: Server, b: Server) =>
    (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name)

  if (sortBy === 'default') {
    // 默认排序下将在线节点置前、离线节点沉底聚合，避免双栏 compact 中单行离线卡产生大片洞状留白
    return [...servers].sort((a, b) => {
      const oa = onlineMap.get(a.id) ? 1 : 0
      const ob = onlineMap.get(b.id) ? 1 : 0
      if (oa !== ob) return ob - oa
      return baseCompare(a, b)
    })
  }

  const mul = sortDir === 'asc' ? 1 : -1

  if (sortBy === 'name') {
    return [...servers].sort(
      (a, b) => a.name.localeCompare(b.name) * mul || baseCompare(a, b)
    )
  }

  return [...servers].sort((a, b) => {
    const va = numericValue(a, sortBy, onlineMap, rates)
    const vb = numericValue(b, sortBy, onlineMap, rates)
    // 缺失值统一排在最后，不受升降序影响
    if (va === null && vb === null) return baseCompare(a, b)
    if (va === null) return 1
    if (vb === null) return -1
    if (va !== vb) return (va - vb) * mul
    return baseCompare(a, b)
  })
}

export function useServerFilters() {
  const [searchParams, setSearchParams] = useSearchParams()

  const region = searchParams.get('region') || 'all'
  const status = readStatus(searchParams.get('status'))
  const query = searchParams.get('q') || ''
  const sortBy = readSortField(searchParams.get('sort'))
  const sortDir = readSortDir(searchParams.get('dir'))
  const deferredQuery = React.useDeferredValue(query)

  const updateParam = React.useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          mutate(next)
          return next
        },
        { replace: true }
      )
    },
    [setSearchParams]
  )

  const setRegion = React.useCallback(
    (next: string) => {
      updateParam((p) => {
        if (!next || next === 'all') p.delete('region')
        else p.set('region', next)
      })
    },
    [updateParam]
  )

  const setStatus = React.useCallback(
    (next: StatusFilter) => {
      updateParam((p) => {
        if (next === 'all') p.delete('status')
        else p.set('status', next)
      })
    },
    [updateParam]
  )

  const setQuery = React.useCallback(
    (next: string) => {
      updateParam((p) => {
        if (!next) p.delete('q')
        else p.set('q', next)
      })
    },
    [updateParam]
  )

  // 三态切换：首次点击降序（名称为升序）→ 反向 → 恢复默认排序
  const toggleSort = React.useCallback(
    (field: Exclude<SortField, 'default'>) => {
      updateParam((p) => {
        const curField = readSortField(p.get('sort'))
        const curDir = readSortDir(p.get('dir'))
        const defaultFirstDir: SortDir =
          field === 'name' || field === 'expire' ? 'asc' : 'desc'

        if (curField !== field) {
          p.set('sort', field)
          p.set('dir', defaultFirstDir)
        } else if (curDir === defaultFirstDir) {
          p.set('dir', defaultFirstDir === 'desc' ? 'asc' : 'desc')
        } else {
          p.delete('sort')
          p.delete('dir')
        }
      })
    },
    [updateParam]
  )

  const resetFilters = React.useCallback(() => {
    updateParam((p) => {
      p.delete('region')
      p.delete('status')
      p.delete('q')
    })
  }, [updateParam])

  const hasActiveFilters =
    region !== 'all' || status !== 'all' || query.trim().length > 0

  return {
    region,
    status,
    query,
    deferredQuery,
    sortBy,
    sortDir,
    hasActiveFilters,
    setRegion,
    setStatus,
    setQuery,
    toggleSort,
    resetFilters,
  }
}
