import * as React from 'react'
import { useSearchParams } from 'react-router-dom'

import { normalizeRegionCode, normalizeServerGroup } from '@/lib/format'
import {
  sortServers,
  type SortDir,
  type SortField,
} from '@/lib/server-sort'

export { sortServers, type SortDir, type SortField }

export type StatusFilter = 'all' | 'online' | 'offline'

export const ALL_FILTER_TAB = '__all__'

export function encodeFilterTab(prefix: 'g' | 'r', value: string | null): string {
  return value === null ? ALL_FILTER_TAB : `${prefix}:${value}`
}

export function decodeFilterTab(prefix: 'g' | 'r', tab: string): string | null {
  if (!tab || tab === ALL_FILTER_TAB) return null
  const expected = `${prefix}:`
  return tab.startsWith(expected) ? tab.slice(expected.length) : tab
}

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

  const rawGroup = searchParams.get('group')
  const group: string | null =
    rawGroup && rawGroup.trim() !== '' ? normalizeServerGroup(rawGroup) : null

  const rawRegion = searchParams.get('region')
  const region: string | null =
    rawRegion && rawRegion.trim() !== ''
      ? normalizeRegionCode(rawRegion) || null
      : null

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
    (next: string | null) => {
      updateParam((p) => {
        if (next === null || next.trim() === '') p.delete('group')
        else p.set('group', normalizeServerGroup(next))
      })
    },
    [updateParam]
  )

  const setRegion = React.useCallback(
    (next: string | null) => {
      updateParam((p) => {
        const normalized = next ? normalizeRegionCode(next) : ''
        if (!normalized) p.delete('region')
        else p.set('region', normalized)
      })
    },
    [updateParam]
  )

  const clearInvalidFilters = React.useCallback(
    (opts: { clearGroup?: boolean; clearRegion?: boolean }) => {
      if (!opts.clearGroup && !opts.clearRegion) return
      updateParam((p) => {
        if (opts.clearGroup) p.delete('group')
        if (opts.clearRegion) p.delete('region')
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

  // 三态切换：首次点击降序（名称/到期为升序）→ 反向 → 恢复默认排序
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

  const clearSort = React.useCallback(() => {
    updateParam((p) => {
      p.delete('sort')
      p.delete('dir')
    })
  }, [updateParam])

  const resetFilters = React.useCallback(() => {
    updateParam((p) => {
      p.delete('group')
      p.delete('region')
      p.delete('status')
      p.delete('q')
    })
  }, [updateParam])

  const hasActiveFilters =
    group !== null ||
    region !== null ||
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
    clearInvalidFilters,
    setStatus,
    setQuery,
    toggleSort,
    clearSort,
    resetFilters,
  }
}
