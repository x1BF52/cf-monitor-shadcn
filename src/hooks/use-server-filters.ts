import * as React from 'react'
import { useSearchParams } from 'react-router-dom'

import {
  sortServers,
  type SortDir,
  type SortField,
} from '@/lib/server-sort'

export { sortServers, type SortDir, type SortField }

export type StatusFilter = 'all' | 'online' | 'offline'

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

export function useServerFilters() {
  const [searchParams, setSearchParams] = useSearchParams()

  const group = searchParams.get('group') || 'all'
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

  const setGroup = React.useCallback(
    (next: string) => {
      updateParam((p) => {
        if (!next || next === 'all') p.delete('group')
        else p.set('group', next)
      })
    },
    [updateParam]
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
      p.delete('group')
      p.delete('region')
      p.delete('status')
      p.delete('q')
    })
  }, [updateParam])

  const hasActiveFilters =
    group !== 'all' ||
    region !== 'all' ||
    status !== 'all' ||
    query.trim().length > 0

  return {
    group,
    region,
    status,
    query,
    deferredQuery,
    sortBy,
    sortDir,
    hasActiveFilters,
    setGroup,
    setRegion,
    setStatus,
    setQuery,
    toggleSort,
    resetFilters,
  }
}
