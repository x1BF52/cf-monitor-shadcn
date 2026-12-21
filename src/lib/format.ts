// 数值格式化工具。CF-Server-Monitor 的内存 / 磁盘单位为 MB，网络速率为 B/s。
import { parseExpiryEndMs, parsePriceInfo } from './finance.ts'

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const
const SPEED_UNITS = ['B/s', 'KB/s', 'MB/s', 'GB/s', 'TB/s'] as const
const MS_PER_DAY = 24 * 60 * 60 * 1000

export function formatBytes(bytes?: number, decimals = 1): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes)) return '-'
  if (bytes <= 0) return '0 B'
  const rawIdx = Math.floor(Math.log(bytes) / Math.log(1024))
  const i = Math.max(0, Math.min(rawIdx, BYTE_UNITS.length - 1))
  const unit = BYTE_UNITS[i] ?? 'B'
  if (i === 0) {
    return `${bytes < 1 ? Number(bytes.toFixed(2)) : Math.round(bytes)} ${unit}`
  }
  return `${(bytes / Math.pow(1024, i)).toFixed(decimals)} ${unit}`
}

export function formatMB(mb?: number, decimals = 1): string {
  if (mb === undefined || mb === null || !Number.isFinite(mb)) return '-'
  return formatBytes(mb * 1024 * 1024, decimals)
}

export function formatSpeed(bytesPerSec?: number): string {
  if (
    bytesPerSec === undefined ||
    bytesPerSec === null ||
    !Number.isFinite(bytesPerSec)
  ) {
    return '-'
  }
  if (bytesPerSec <= 0) return '0 B/s'
  const rawIdx = Math.floor(Math.log(Math.max(bytesPerSec, 1)) / Math.log(1024))
  const i = Math.max(0, Math.min(rawIdx, SPEED_UNITS.length - 1))
  const unit = SPEED_UNITS[i] ?? 'B/s'
  const value = bytesPerSec / Math.pow(1024, i)
  if (i === 0) {
    return `${bytesPerSec < 1 ? Number(bytesPerSec.toFixed(1)) : Math.round(bytesPerSec)} ${unit}`
  }
  return `${value.toFixed(1)} ${unit}`
}

export function usedPercent(used?: number, total?: number): number {
  if (
    used === undefined ||
    total === undefined ||
    !Number.isFinite(used) ||
    !Number.isFinite(total) ||
    total <= 0
  ) {
    return 0
  }
  return Math.min(100, Math.max(0, (used / total) * 100))
}

export function formatPercentSmart(
  percent: number,
  options?: { minDecimals?: number }
): string {
  if (!Number.isFinite(percent) || percent <= 0) return '0%'
  if (percent < 1) {
    return options?.minDecimals === 1 ? `${percent.toFixed(1)}%` : '<1%'
  }
  if (percent < 10) return `${percent.toFixed(1)}%`
  return `${Math.round(percent)}%`
}

export function formatUptime(bootTime?: number, now = Date.now()): string {
  if (!bootTime || !Number.isFinite(bootTime)) return '-'
  const seconds = Math.floor((now - bootTime) / 1000)
  if (seconds <= 0) return '-'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}天 ${hours}小时`
  if (hours > 0) return `${hours}小时 ${minutes}分`
  return `${minutes}分钟`
}

export function timeAgo(ts?: number, now = Date.now()): string {
  if (!ts || !Number.isFinite(ts)) return '-'
  const diff = now - ts
  if (diff < 0) return '刚刚'
  const seconds = Math.floor(diff / 1000)
  if (seconds < 5) return '刚刚'
  if (seconds < 60) return `${seconds}秒前`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}小时前`
  return `${Math.floor(hours / 24)}天前`
}

export const ONLINE_THRESHOLD_MS = 5 * 60 * 1000

export function isOnline(
  server: { last_updated?: number },
  now = Date.now()
): boolean {
  return (
    typeof server.last_updated === 'number' &&
    Number.isFinite(server.last_updated) &&
    now - server.last_updated < ONLINE_THRESHOLD_MS
  )
}

export function truncate(text: string | undefined, max = 40): string {
  if (!text) return ''
  return text.length > max ? `${text.slice(0, max)}…` : text
}

const CYCLE_LABELS: Record<string, string> = {
  month: '月',
  monthly: '月',
  quarter: '季',
  quarterly: '季',
  half_year: '半年',
  semiannual: '半年',
  year: '年',
  yearly: '年',
  annual: '年',
  two_years: '2年',
  three_years: '3年',
  four_years: '4年',
  five_years: '5年',
}

export function formatPrice(
  price?: string | number,
  currency?: string,
  cycle?: string
): string {
  const parsed = parsePriceInfo(price, currency)
  if (!parsed.valid) return '-'
  if (parsed.amount <= 0) return '免费'
  const unit = cycle ? CYCLE_LABELS[cycle] || CYCLE_LABELS[cycle.toLowerCase()] || cycle : ''
  return `${parsed.symbol}${parsed.rawAmount}${unit ? `/${unit}` : ''}`
}

export type ExpiryTone = 'muted' | 'warning' | 'destructive'

export function formatExpiry(
  dateStr?: string,
  now = Date.now()
): {
  text: string
  tone: ExpiryTone
  daysLeft: number | null
} {
  if (!dateStr || !dateStr.trim()) {
    return { text: '永久', tone: 'muted', daysLeft: null }
  }
  const endMs = parseExpiryEndMs(dateStr)
  if (endMs === null) {
    return { text: dateStr, tone: 'muted', daysLeft: null }
  }
  const diffMs = endMs - now
  if (diffMs <= 0) {
    const overdueDays = Math.max(1, Math.ceil(-diffMs / MS_PER_DAY))
    return {
      text: `已过期 ${overdueDays} 天`,
      tone: 'destructive',
      daysLeft: -overdueDays,
    }
  }
  // 距离到期当天结束不足 24 小时视为今日到期
  if (diffMs <= MS_PER_DAY) {
    return { text: '今日到期', tone: 'warning', daysLeft: 0 }
  }
  const days = Math.floor(diffMs / MS_PER_DAY)
  if (days <= 30) {
    return { text: `剩余 ${days} 天`, tone: 'warning', daysLeft: days }
  }
  return { text: `剩余 ${days} 天`, tone: 'muted', daysLeft: days }
}

export function trafficLimitBytes(limit?: string | number): number | null {
  if (limit === undefined || limit === null || limit === '') return null
  const n = Number(limit)
  if (!Number.isFinite(n) || n <= 0) return null
  return n * 1024 ** 3
}

export function trafficUsedBytes(server: {
  net_rx_monthly?: number
  net_tx_monthly?: number
  traffic_calc_type?: string
}): number {
  const rx = Number.isFinite(server.net_rx_monthly) ? (server.net_rx_monthly ?? 0) : 0
  const tx = Number.isFinite(server.net_tx_monthly) ? (server.net_tx_monthly ?? 0) : 0
  switch (server.traffic_calc_type) {
    case 'up':
      return tx
    case 'down':
      return rx
    case 'max':
      return Math.max(rx, tx)
    case 'min':
      return Math.min(rx, tx)
    default:
      return rx + tx
  }
}

export function formatTrafficPercent(percent: number): string {
  if (!Number.isFinite(percent) || percent <= 0) return '0%'
  if (percent < 0.01) return '<0.01%'
  if (percent < 1) return `${percent.toFixed(2)}%`
  return `${percent.toFixed(1)}%`
}
