import {
  parseExpiryEndMs,
  parsePriceInfo,
  type ExchangeRates,
} from './finance.ts'
import {
  parseBootTimeMs,
  trafficLimitBytes,
  trafficUsedBytes,
  usedPercent,
} from './format.ts'
import type { Server } from './types.ts'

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

  // 流量排序拆分「有配额组（按百分比）」与「无配额组（按已用字节）」，避免两种单位混排
  if (sortBy === 'traffic') {
    return [...servers].sort((a, b) => {
      const limA = trafficLimitBytes(a.traffic_limit)
      const limB = trafficLimitBytes(b.traffic_limit)
      const hasLimA = limA !== null
      const hasLimB = limB !== null
      if (hasLimA !== hasLimB) return hasLimA ? -1 : 1
      const usedA = trafficUsedBytes(a)
      const usedB = trafficUsedBytes(b)
      if (hasLimA && hasLimB) {
        const pctA = (usedA / limA) * 100
        const pctB = (usedB / limB) * 100
        if (pctA !== pctB) return (pctA - pctB) * mul
        return baseCompare(a, b)
      }
      if (usedA !== usedB) return (usedA - usedB) * mul
      return baseCompare(a, b)
    })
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
