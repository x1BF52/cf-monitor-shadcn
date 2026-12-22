// 移植并增强自 CF-Server-Monitor 官方默认主题 src/frontend/utils/finance.js
// 以人民币（CNY）为基准做汇率换算与「剩余价值」统计。
import { isFreeServer } from './server-tags.ts'

export { isFreeServer }

export type ExchangeRates = Record<string, number>

const MS_PER_DAY = 24 * 60 * 60 * 1000
const LONG_TERM_YEARS = 100
const RATE_CACHE_KEY = 'cfsm-finance-rates-cny-v1'

// rate 含义：1 CNY = rate 外币。CNY 固定为 1。
const CURRENCY_CONFIG: Record<string, { rate: number; symbol: string }> = {
  AED: { rate: 0.5435, symbol: 'د.إ' },
  AUD: { rate: 0.20941, symbol: 'A$' },
  BDT: { rate: 18.02, symbol: '৳' },
  BRL: { rate: 0.74734, symbol: 'R$' },
  CAD: { rate: 0.20691, symbol: 'C$' },
  CHF: { rate: 0.11746, symbol: 'CHF' },
  CNY: { rate: 1, symbol: '¥' },
  CZK: { rate: 3.0787, symbol: 'Kč' },
  DKK: { rate: 0.95296, symbol: 'kr' },
  EGP: { rate: 7.15, symbol: 'EGP' },
  EUR: { rate: 0.1275, symbol: '€' },
  GBP: { rate: 0.11027, symbol: '£' },
  GTQ: { rate: 1.14, symbol: 'Q' },
  HKD: { rate: 1.1594, symbol: 'HK$' },
  HUF: { rate: 44.688, symbol: 'Ft' },
  IDR: { rate: 2622.37, symbol: 'Rp' },
  ILS: { rate: 0.43085, symbol: '₪' },
  INR: { rate: 14.0178, symbol: '₹' },
  ISK: { rate: 18.4626, symbol: 'kr' },
  JPY: { rate: 23.707, symbol: '¥' },
  KRW: { rate: 224.11, symbol: '₩' },
  KZT: { rate: 64, symbol: '₸' },
  LKR: { rate: 44.4, symbol: 'LKR' },
  MXN: { rate: 2.5472, symbol: 'Mex$' },
  MYR: { rate: 0.59945, symbol: 'RM' },
  MNT: { rate: 530, symbol: '₮' },
  NGN: { rate: 225.6, symbol: '₦' },
  NOK: { rate: 1.4096, symbol: 'kr' },
  NZD: { rate: 0.2535, symbol: 'NZ$' },
  PHP: { rate: 8.9288, symbol: '₱' },
  PKR: { rate: 41.5, symbol: '₨' },
  PLN: { rate: 0.54138, symbol: 'zł' },
  RON: { rate: 0.66769, symbol: 'lei' },
  RUB: { rate: 11.9, symbol: '₽' },
  SAR: { rate: 0.555, symbol: '﷼' },
  SEK: { rate: 1.3895, symbol: 'kr' },
  SGD: { rate: 0.18975, symbol: 'S$' },
  THB: { rate: 4.8172, symbol: '฿' },
  TRY: { rate: 6.849, symbol: '₺' },
  UAH: { rate: 3.6, symbol: '₴' },
  USD: { rate: 0.14799, symbol: '$' },
  VND: { rate: 3500, symbol: '₫' },
  ZAR: { rate: 2.3995, symbol: 'R' },
}

export const DEFAULT_EXCHANGE_RATES: ExchangeRates = Object.fromEntries(
  Object.entries(CURRENCY_CONFIG).map(([code, cfg]) => [code, cfg.rate])
)

const CURRENCY_SYMBOLS: Record<string, string> = Object.fromEntries(
  Object.entries(CURRENCY_CONFIG).map(([code, cfg]) => [code, cfg.symbol])
)

const SUPPORTED_CURRENCIES = Object.keys(CURRENCY_CONFIG)

const CURRENCY_ALIASES: Record<string, string> = {
  $: 'USD',
  'US$': 'USD',
  USD: 'USD',
  '¥': 'CNY',
  '￥': 'CNY',
  CNY: 'CNY',
  RMB: 'CNY',
  'CN¥': 'CNY',
  '¥JPY': 'JPY',
  'JP¥': 'JPY',
  JPY: 'JPY',
  '€': 'EUR',
  EUR: 'EUR',
  '£': 'GBP',
  GBP: 'GBP',
  'HK$': 'HKD',
  HKD: 'HKD',
  'A$': 'AUD',
  AUD: 'AUD',
  'C$': 'CAD',
  CAD: 'CAD',
  'S$': 'SGD',
  SGD: 'SGD',
  'NZ$': 'NZD',
  NZD: 'NZD',
  'Mex$': 'MXN',
  MXN: 'MXN',
  '₣': 'CHF',
  CHF: 'CHF',
  '₩': 'KRW',
  KRW: 'KRW',
  '₹': 'INR',
  INR: 'INR',
  '฿': 'THB',
  THB: 'THB',
  '₫': 'VND',
  VND: 'VND',
  '₱': 'PHP',
  PHP: 'PHP',
  RP: 'IDR',
  IDR: 'IDR',
  RM: 'MYR',
  MYR: 'MYR',
  '₺': 'TRY',
  TRY: 'TRY',
  '₪': 'ILS',
  ILS: 'ILS',
  '৳': 'BDT',
  BDT: 'BDT',
  '₨': 'PKR',
  PKR: 'PKR',
  LKR: 'LKR',
  '₮': 'MNT',
  MNT: 'MNT',
  '₽': 'RUB',
  RUB: 'RUB',
  'R$': 'BRL',
  BRL: 'BRL',
  KR: 'SEK',
  SEK: 'SEK',
  NOK: 'NOK',
  DKK: 'DKK',
  'ZŁ': 'PLN',
  'zł': 'PLN',
  PLN: 'PLN',
  '₴': 'UAH',
  UAH: 'UAH',
  '₸': 'KZT',
  KZT: 'KZT',
  R: 'ZAR',
  ZAR: 'ZAR',
  '₦': 'NGN',
  NGN: 'NGN',
  EGP: 'EGP',
  'د.إ': 'AED',
  AED: 'AED',
  '﷼': 'SAR',
  SAR: 'SAR',
  Q: 'GTQ',
  GTQ: 'GTQ',
}

const BILLING_CYCLE_DAYS: Record<string, number> = {
  month: 30,
  monthly: 30,
  月: 30,
  月付: 30,
  quarter: 90,
  quarterly: 90,
  季: 90,
  季付: 90,
  half_year: 180,
  semiannual: 180,
  半年: 180,
  半年付: 180,
  year: 365,
  yearly: 365,
  annual: 365,
  annually: 365,
  年: 365,
  年付: 365,
  two_years: 730,
  biennial: 730,
  three_years: 1095,
  triennial: 1095,
  four_years: 1460,
  five_years: 1825,
}

// 多字符前缀必须优先于单字符前缀（如 US$ 必须在 S$ 之前，避免 US$ 被误识别为 SGD）
const PRICE_CURRENCY_PATTERNS: [RegExp, string][] = [
  [/Mex\$/i, 'MXN'],
  [/US\$/i, 'USD'],
  [/HK\$/i, 'HKD'],
  [/NZ\$/i, 'NZD'],
  [/(?:^|[^A-Z])A\$/i, 'AUD'],
  [/(?:^|[^A-Z])C\$/i, 'CAD'],
  [/(?:^|[^A-Z])S\$/i, 'SGD'],
  [/(?:^|[^A-Z])R\$/i, 'BRL'],
  [/(?:JP[¥￥]|[¥￥]\s*JPY)/i, 'JPY'],
  [/CN[¥￥]/i, 'CNY'],
]

const CNY_FORMAT_STANDARD = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
  notation: 'standard',
})

const CNY_FORMAT_COMPACT = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
  notation: 'compact',
})

const EXCHANGE_RATE_APIS: { url: string; parse: (data: unknown) => unknown }[] = [
  {
    url: 'https://api.frankfurter.dev/v1/latest?base=CNY',
    parse: (data) => (data as { rates?: unknown })?.rates,
  },
  {
    url: 'https://open.er-api.com/v6/latest/CNY',
    parse: (data) => (data as { rates?: unknown })?.rates,
  },
]

export function resolveFinanceCurrency(value?: string): {
  code: string
  known: boolean
} {
  const raw = String(value || '').trim()
  if (!raw) return { code: 'CNY', known: true }
  const upper = raw.toUpperCase()
  const code = CURRENCY_ALIASES[raw] || CURRENCY_ALIASES[upper] || upper
  if (code in DEFAULT_EXCHANGE_RATES) {
    return { code, known: true }
  }
  return { code: upper, known: false }
}

export function normalizeFinanceCurrency(value?: string): string {
  const resolved = resolveFinanceCurrency(value)
  return resolved.known ? resolved.code : 'CNY'
}

export function currencySymbol(code: string): string {
  return CURRENCY_SYMBOLS[code] || code || '¥'
}

function detectCurrencyFromPrice(price?: string | number): string {
  const raw = String(price || '').trim()
  if (!raw) return 'CNY'
  for (const [pattern, code] of PRICE_CURRENCY_PATTERNS) {
    if (pattern.test(raw)) return code
  }
  const isoMatch = raw.match(/\b([A-Z]{3})\b/i)
  const isoCode = isoMatch?.[1]?.toUpperCase()
  if (isoCode && isoCode in DEFAULT_EXCHANGE_RATES) {
    return isoCode
  }
  if (/[¥￥]/.test(raw)) return 'CNY'
  if (/€/.test(raw)) return 'EUR'
  if (/£/.test(raw)) return 'GBP'
  if (/\$/.test(raw)) return 'USD'
  return 'CNY'
}

export interface ParsedPrice {
  valid: boolean
  amount: number
  rawAmount: string
  currency: string
  knownCurrency: boolean
  symbol: string
}

// 统一的价格解析函数，供展示（formatPrice）与财务统计共同使用，消除两套解析口径差异
export function parsePriceInfo(
  price?: string | number,
  currency?: string
): ParsedPrice {
  if (price === undefined || price === null || price === '') {
    return {
      valid: false,
      amount: 0,
      rawAmount: '',
      currency: 'CNY',
      knownCurrency: true,
      symbol: '¥',
    }
  }
  const explicitCurrency = currency?.trim()
  const resolved = explicitCurrency
    ? resolveFinanceCurrency(explicitCurrency)
    : resolveFinanceCurrency(detectCurrencyFromPrice(price))
  const symbol = explicitCurrency || currencySymbol(resolved.code)

  if (typeof price === 'number') {
    if (!Number.isFinite(price)) {
      return {
        valid: false,
        amount: 0,
        rawAmount: '',
        currency: resolved.code,
        knownCurrency: resolved.known,
        symbol,
      }
    }
    return {
      valid: true,
      amount: price,
      rawAmount: String(price),
      currency: resolved.code,
      knownCurrency: resolved.known,
      symbol,
    }
  }

  const raw = String(price).trim()
  if (!raw) {
    return {
      valid: false,
      amount: 0,
      rawAmount: '',
      currency: resolved.code,
      knownCurrency: resolved.known,
      symbol,
    }
  }

  const direct = Number(raw)
  if (Number.isFinite(direct)) {
    return {
      valid: true,
      amount: direct,
      rawAmount: raw,
      currency: resolved.code,
      knownCurrency: resolved.known,
      symbol,
    }
  }

  const match = raw.match(/-?\d[\d,]*(?:\.\d+)?/)
  if (!match) {
    return {
      valid: false,
      amount: 0,
      rawAmount: '',
      currency: resolved.code,
      knownCurrency: resolved.known,
      symbol,
    }
  }
  const normalizedNum = match[0].replace(/,/g, '')
  const parsed = Number(normalizedNum)
  if (!Number.isFinite(parsed)) {
    return {
      valid: false,
      amount: 0,
      rawAmount: '',
      currency: resolved.code,
      knownCurrency: resolved.known,
      symbol,
    }
  }
  return {
    valid: true,
    amount: parsed,
    rawAmount: match[0],
    currency: resolved.code,
    knownCurrency: resolved.known,
    symbol,
  }
}

// 统一解析到期日：校验合法日历日期，并视为到期当天的本地结束时刻（次日 00:00:00），
// 保证到期当天剩余价值与到期倒计时状态完全一致且不接受 2026-02-32 等非法进位日期。
export function parseExpiryEndMs(expireDate?: string): number | null {
  const raw = String(expireDate || '').trim()
  if (!raw) return null
  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (dateOnly) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    const check = new Date(year, month - 1, day, 0, 0, 0, 0)
    if (
      check.getFullYear() !== year ||
      check.getMonth() !== month - 1 ||
      check.getDate() !== day
    ) {
      return null
    }
    const end = new Date(year, month - 1, day + 1, 0, 0, 0, 0).getTime()
    return Number.isFinite(end) ? end : null
  }
  const parsed = new Date(raw).getTime()
  return Number.isFinite(parsed) ? parsed : null
}

function serverPriceCNY(
  server: { price?: string | number; currency?: string },
  rates: ExchangeRates
): number {
  const parsed = parsePriceInfo(server.price, server.currency)
  if (!parsed.valid || !parsed.knownCurrency || parsed.amount <= 0) return 0
  if (parsed.currency === 'CNY') return parsed.amount
  const rate = rates[parsed.currency] || DEFAULT_EXCHANGE_RATES[parsed.currency] || 0
  return rate > 0 ? parsed.amount / rate : 0
}

function billingCycleDays(server: { billing_cycle?: string }): number {
  const raw = String(server.billing_cycle || '').trim()
  if (!raw) return 0
  const known = BILLING_CYCLE_DAYS[raw] || BILLING_CYCLE_DAYS[raw.toLowerCase()]
  if (known) return known
  const numeric = Number(raw)
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0
}

// 按本地日历精确判断是否超过 100 个自然年（避免按 365 天估算产生约 24 天闰日偏差）
export function isPermanentExpiry(
  expiredAtMs: number,
  now = Date.now()
): boolean {
  if (!Number.isFinite(expiredAtMs) || !Number.isFinite(now)) return false
  const base = new Date(now)
  const boundary = new Date(
    base.getFullYear() + LONG_TERM_YEARS,
    base.getMonth(),
    base.getDate(),
    base.getHours(),
    base.getMinutes(),
    base.getSeconds(),
    base.getMilliseconds()
  ).getTime()
  return expiredAtMs > boundary
}

export function remainingValueCNY(
  server: {
    price?: string | number
    currency?: string
    billing_cycle?: string
    expire_date?: string
    tags?: string
  },
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
  now = Date.now()
): number {
  if (isFreeServer(server)) return 0
  const priceCNY = serverPriceCNY(server, rates)
  if (priceCNY <= 0) return 0

  const expireDate = String(server.expire_date || '').trim()
  // 无到期日（如按量计费/未填到期日）不虚构剩余价值，与官方默认主题口径一致；
  // 真正一次性买断的长期节点可通过 >100 个自然年到期日（如 2150-01-01）计入原价。
  if (!expireDate) return 0
  const expiredAt = parseExpiryEndMs(expireDate)
  if (expiredAt === null) return 0

  const diffMs = expiredAt - now
  if (diffMs <= 0) return 0
  if (isPermanentExpiry(expiredAt, now)) return priceCNY

  const cycleDays = billingCycleDays(server)
  if (cycleDays <= 0) return 0

  return Math.min(priceCNY, (priceCNY * diffMs) / (cycleDays * MS_PER_DAY))
}

// 所有节点原价合计（人民币，跳过「白嫖中」）
export function sumTotalValueCNY(
  servers: {
    price?: string | number
    currency?: string
    tags?: string
  }[],
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES
): number {
  let total = 0
  for (const server of servers) {
    if (isFreeServer(server)) continue
    total += serverPriceCNY(server, rates)
  }
  return total
}

export function sumRemainingValueCNY(
  servers: {
    price?: string | number
    currency?: string
    billing_cycle?: string
    expire_date?: string
    tags?: string
  }[],
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
  now = Date.now()
): number {
  let total = 0
  for (const server of servers) {
    if (isFreeServer(server)) continue
    total += remainingValueCNY(server, rates, now)
  }
  return total
}

export function formatCNY(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0
  const formatter =
    Math.abs(safe) >= 100000 ? CNY_FORMAT_COMPACT : CNY_FORMAT_STANDARD
  return `${CURRENCY_SYMBOLS.CNY || '¥'}${formatter.format(safe)}`
}

export async function getDailyExchangeRates(): Promise<{
  rates: ExchangeRates
  source: string
}> {
  const today = getTodayDateKey()
  const cached = readCachedExchangeRates()
  if (cached?.date === today) {
    return { rates: cached.rates, source: 'cache' }
  }

  const fetched = await fetchExchangeRates()
  if (fetched) {
    writeCachedExchangeRates(fetched, today)
    return { rates: fetched, source: 'network' }
  }

  if (cached) return { rates: cached.rates, source: 'stale-cache' }
  return { rates: DEFAULT_EXCHANGE_RATES, source: 'default' }
}

async function fetchExchangeRates(): Promise<ExchangeRates | null> {
  for (const api of EXCHANGE_RATE_APIS) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 5000)
      let data: unknown
      try {
        const res = await fetch(api.url, { signal: controller.signal })
        if (!res.ok) continue
        data = await res.json()
      } finally {
        clearTimeout(timer)
      }
      const rates = sanitizeExchangeRates(api.parse(data))
      if (rates) return rates
    } catch {
      /* 换下一个汇率源 */
    }
  }
  return null
}

export function sanitizeExchangeRates(rates: unknown): ExchangeRates | null {
  if (!rates || typeof rates !== 'object' || Array.isArray(rates)) return null
  const source = rates as Record<string, unknown>
  const result: ExchangeRates = { ...DEFAULT_EXCHANGE_RATES, CNY: 1 }
  let validCount = 0
  for (const currency of SUPPORTED_CURRENCIES) {
    if (currency === 'CNY') continue
    const rawVal = source[currency]
    const value =
      typeof rawVal === 'number'
        ? rawVal
        : typeof rawVal === 'string' && rawVal.trim() !== ''
          ? Number(rawVal)
          : NaN
    if (Number.isFinite(value) && value > 0) {
      result[currency] = value
      validCount += 1
    }
  }
  // 必须至少包含若干真实外币汇率，避免空对象 {} 或布尔值误判成功并阻断备用源
  return validCount > 0 ? result : null
}

function readCachedExchangeRates(): { date: string; rates: ExchangeRates } | null {
  try {
    const raw = localStorage.getItem(RATE_CACHE_KEY)
    if (!raw) return null
    const cache = JSON.parse(raw) as { base?: string; date?: string; rates?: unknown }
    const rates = sanitizeExchangeRates(cache?.rates)
    if (cache?.base !== 'CNY' || !cache?.date || !rates) return null
    return { date: cache.date, rates }
  } catch {
    return null
  }
}

function writeCachedExchangeRates(rates: ExchangeRates, date: string) {
  try {
    localStorage.setItem(
      RATE_CACHE_KEY,
      JSON.stringify({ base: 'CNY', date, fetchedAt: Date.now(), rates })
    )
  } catch {
    /* 缓存失败不影响统计 */
  }
}

function getTodayDateKey(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
