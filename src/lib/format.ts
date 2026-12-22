// 数值格式化工具。CF-Server-Monitor 的内存 / 磁盘单位为 MB，网络速率为 B/s。
import { isPermanentExpiry, parseExpiryEndMs, parsePriceInfo } from './finance.ts'
export { filterDisplayTags, parseServerTags } from './server-tags.ts'

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const
const SPEED_UNITS = ['B/s', 'KB/s', 'MB/s', 'GB/s', 'TB/s'] as const
const MS_PER_DAY = 24 * 60 * 60 * 1000

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export function formatBytes(bytes?: number | string, decimals = 1): string {
  const n = toFiniteNumber(bytes)
  if (n === null) return '-'
  if (n <= 0) return '0 B'
  const rawIdx = Math.floor(Math.log(n) / Math.log(1024))
  const i = Math.max(0, Math.min(rawIdx, BYTE_UNITS.length - 1))
  const unit = BYTE_UNITS[i] ?? 'B'
  if (i === 0) {
    return `${n < 1 ? Number(n.toFixed(2)) : Math.round(n)} ${unit}`
  }
  return `${(n / Math.pow(1024, i)).toFixed(decimals)} ${unit}`
}

export function formatMB(mb?: number | string, decimals = 1): string {
  const n = toFiniteNumber(mb)
  if (n === null) return '-'
  return formatBytes(n * 1024 * 1024, decimals)
}

const COMPACT_SPEED_UNITS = ['B/s', 'K/s', 'M/s', 'G/s', 'T/s'] as const

export function formatSpeed(bytesPerSec?: number | string): string {
  const n = toFiniteNumber(bytesPerSec)
  if (n === null) return '-'
  if (n <= 0) return '0 B/s'
  const rawIdx = Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024))
  const i = Math.max(0, Math.min(rawIdx, SPEED_UNITS.length - 1))
  const unit = SPEED_UNITS[i] ?? 'B/s'
  const value = n / Math.pow(1024, i)
  if (i === 0) {
    return `${n < 1 ? Number(n.toFixed(1)) : Math.round(n)} ${unit}`
  }
  return `${value.toFixed(1)} ${unit}`
}

// 紧凑速率格式（用于极简横条和移动端概览卡，避免省略号截断丢失单位）
export function formatSpeedCompact(bytesPerSec?: number | string): string {
  const n = toFiniteNumber(bytesPerSec)
  if (n === null) return '-'
  if (n <= 0) return '0B/s'
  const rawIdx = Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024))
  const i = Math.max(0, Math.min(rawIdx, COMPACT_SPEED_UNITS.length - 1))
  const unit = COMPACT_SPEED_UNITS[i] ?? 'B/s'
  const value = n / Math.pow(1024, i)
  if (i === 0) return `${Math.round(n)}${unit}`
  if (value >= 100) return `${Math.round(value)}${unit}`
  return `${Number(value.toFixed(1))}${unit}`
}

export type UsageTone = 'normal' | 'warning' | 'destructive'

// 全站统一资源告警阈值（75% 警告 / 90% 危险），保证四视图与详情页语义完全一致
export function getUsageTone(percent: number): UsageTone {
  if (!Number.isFinite(percent)) return 'normal'
  if (percent >= 90) return 'destructive'
  if (percent >= 75) return 'warning'
  return 'normal'
}

export function getUsageBarClass(
  percent: number,
  normalClass = 'bg-[var(--status-online-dot)]'
): string {
  const tone = getUsageTone(percent)
  if (tone === 'destructive') return 'bg-destructive'
  if (tone === 'warning') return 'bg-warning'
  return normalClass
}

export function usedPercent(
  used?: number | string,
  total?: number | string
): number {
  const u = toFiniteNumber(used)
  const t = toFiniteNumber(total)
  if (u === null || t === null || t <= 0) {
    return 0
  }
  return Math.min(100, Math.max(0, (u / t) * 100))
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

export function parseBootTimeMs(bootTime?: number | string): number | null {
  const bt = toFiniteNumber(bootTime)
  if (bt === null || bt <= 0) return null
  // 兼容秒级与毫秒级时间戳
  return bt < 1e12 ? bt * 1000 : bt
}

export function formatUptime(
  bootTime?: number | string,
  now = Date.now()
): string {
  const bootMs = parseBootTimeMs(bootTime)
  if (bootMs === null) return '-'
  const seconds = Math.floor((now - bootMs) / 1000)
  if (seconds <= 0) return '-'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}天 ${hours}小时`
  if (hours > 0) return `${hours}小时 ${minutes}分`
  return `${minutes}分钟`
}

// 兼容 D1 返回的 "0" / "1" / 0 / 1 / boolean 标志，避免非空字符串 "0" 被误判为 true
export function isFlagEnabled(value: unknown): boolean {
  if (value === true || value === 1) return true
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase()
    return trimmed === '1' || trimmed === 'true'
  }
  return false
}

// 解析 CF-Server-Monitor 上报的 GPU 字段（支持 JSON 数组/对象字符串与纯文本）
export function formatGpuInfo(raw?: unknown): string {
  if (raw === null || raw === undefined) return ''
  if (Array.isArray(raw)) {
    const names = raw
      .map((item) => {
        if (typeof item === 'string') return item.trim()
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>
          const name =
            typeof rec.name === 'string'
              ? rec.name.trim()
              : typeof rec.model === 'string'
                ? rec.model.trim()
                : ''
          const util = toFiniteNumber(rec.info ?? rec.utilization ?? rec.util)
          if (!name) return ''
          return util !== null && util > 0 ? `${name} (${util.toFixed(0)}%)` : name
        }
        return ''
      })
      .filter(Boolean)
    return names.join(' / ')
  }
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '[]' || trimmed === '{}') return ''
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (Array.isArray(parsed)) return formatGpuInfo(parsed)
      if (parsed && typeof parsed === 'object') return formatGpuInfo([parsed])
    } catch {
      return trimmed
    }
  }
  return trimmed
}

export function timeAgo(ts?: number | string, now = Date.now()): string {
  const t = toFiniteNumber(ts)
  if (t === null || t <= 0) return '-'
  const diff = now - t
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
  server: { last_updated?: number | string },
  now = Date.now()
): boolean {
  const t = toFiniteNumber(server.last_updated)
  return t !== null && t > 0 && now - t < ONLINE_THRESHOLD_MS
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
  // 无到期日（如按量计费/未填写）返回空文本，不误标为「永久」
  if (!dateStr || !dateStr.trim()) {
    return { text: '', tone: 'muted', daysLeft: null }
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
  // 超长期（>100 个自然年）买断节点展示为「永久」，与剩余价值口径完全一致
  if (isPermanentExpiry(endMs, now)) {
    return { text: '永久', tone: 'muted', daysLeft: days }
  }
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
  net_rx_monthly?: number | string
  net_tx_monthly?: number | string
  traffic_calc_type?: string
}): number {
  const rx = toFiniteNumber(server.net_rx_monthly) ?? 0
  const tx = toFiniteNumber(server.net_tx_monthly) ?? 0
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

export function trafficPercentRaw(
  usedBytes: number,
  limitBytes: number | null
): number {
  if (!limitBytes || limitBytes <= 0 || !Number.isFinite(usedBytes) || usedBytes <= 0) {
    return 0
  }
  return (usedBytes / limitBytes) * 100
}

export function formatTrafficPercent(percent: number): string {
  if (!Number.isFinite(percent) || percent <= 0) return '0%'
  if (percent < 0.01) return '<0.01%'
  if (percent < 1) return `${percent.toFixed(2)}%`
  return `${percent.toFixed(1)}%`
}

export function normalizeServerGroup(group?: string | null): string {
  const label = group?.trim()
  if (!label || label.toLowerCase() === 'default') return 'Default'
  return label
}

// 默认分组 Default 作为未分类占位值隐藏，仅把自定义分组当作轻量标签展示
export function formatGroupTag(group?: string | null): string | null {
  const normalized = normalizeServerGroup(group)
  return normalized === 'Default' ? null : normalized
}

export function normalizeRegionCode(region?: string | null): string {
  return (region ?? '').trim().toUpperCase()
}

export function formatLossPercent(loss: number): string {
  if (!Number.isFinite(loss) || loss <= 0) return '0%'
  if (loss < 0.1) return '<0.1%'
  return loss % 1 === 0 ? `${loss}%` : `${loss.toFixed(1)}%`
}
