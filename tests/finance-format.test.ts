import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  DEFAULT_EXCHANGE_RATES,
  parsePriceInfo,
  remainingValueCNY,
  sanitizeExchangeRates,
  sumTotalValueCNY,
} from '../src/lib/finance.ts'
import {
  formatBytes,
  formatExpiry,
  formatPercentSmart,
  formatPrice,
  formatUptime,
} from '../src/lib/format.ts'

describe('finance & format consistency', () => {
  it('identifies US$, S$, HK$, A$, C$, NZ$, JP¥ accurately without prefix collisions', () => {
    assert.equal(parsePriceInfo('US$49.90').currency, 'USD')
    assert.equal(parsePriceInfo('S$49.90').currency, 'SGD')
    assert.equal(parsePriceInfo('HK$115.94').currency, 'HKD')
    assert.equal(parsePriceInfo('A$20.94').currency, 'AUD')
    assert.equal(parsePriceInfo('C$20.69').currency, 'CAD')
    assert.equal(parsePriceInfo('NZ$25.35').currency, 'NZD')
    assert.equal(parsePriceInfo('JP¥2370.7').currency, 'JPY')
    assert.equal(parsePriceInfo('$14.80').currency, 'USD')

    const usdTotal = sumTotalValueCNY([{ price: 'US$14.799' }])
    const sgdTotal = sumTotalValueCNY([{ price: 'S$18.975' }])
    assert.ok(Math.abs(usdTotal - 100) < 0.5, `US$ expected ~100 CNY, got ${usdTotal}`)
    assert.ok(Math.abs(sgdTotal - 100) < 0.5, `S$ expected ~100 CNY, got ${sgdTotal}`)
  })

  it('uses unified price parser in formatPrice for formatted strings and commas', () => {
    assert.equal(formatPrice('$49.90', undefined, 'year'), '$49.90/年')
    assert.equal(formatPrice('US$49.90', undefined, 'year'), '$49.90/年')
    assert.equal(formatPrice('1,299.00', '¥', 'month'), '¥1,299.00/月')
    assert.equal(formatPrice('0', '¥', 'year'), '免费')
    assert.equal(formatPrice('', '¥', 'year'), '-')
  })

  it('keeps expiry-day remainingValueCNY and formatExpiry consistent', () => {
    const noonOnExpiryDay = new Date(2026, 5, 15, 12, 0, 0).getTime()
    const expiryInfo = formatExpiry('2026-06-15', noonOnExpiryDay)
    assert.equal(expiryInfo.text, '今日到期')
    assert.equal(expiryInfo.tone, 'warning')

    const rem = remainingValueCNY(
      { price: 365, currency: 'CNY', billing_cycle: 'year', expire_date: '2026-06-15' },
      DEFAULT_EXCHANGE_RATES,
      noonOnExpiryDay
    )
    assert.ok(rem > 0 && rem < 1, `expected partial day remaining value, got ${rem}`)

    const nextDay = new Date(2026, 5, 16, 12, 0, 0).getTime()
    const overdue = formatExpiry('2026-06-15', nextDay)
    assert.equal(overdue.text, '已过期 1 天')
    assert.equal(overdue.tone, 'destructive')
    assert.equal(
      remainingValueCNY(
        { price: 365, currency: 'CNY', billing_cycle: 'year', expire_date: '2026-06-15' },
        DEFAULT_EXCHANGE_RATES,
        nextDay
      ),
      0
    )
  })

  it('handles pay-as-you-go (no expiry), long-term buyout, free, and unknown cycle nodes properly', () => {
    const now = new Date(2026, 0, 1, 0, 0, 0).getTime()
    // 无到期日（如按量计费）不虚构剩余价值，且不误标为「永久」
    assert.equal(formatExpiry('', now).text, '')
    assert.equal(formatExpiry(undefined, now).text, '')
    assert.equal(
      remainingValueCNY(
        { price: 0.48, currency: 'USD', billing_cycle: 'month' },
        DEFAULT_EXCHANGE_RATES,
        now
      ),
      0
    )
    // 超长期（>100 个自然年）买断按原价计入，并显示为「永久」；验证严格日历百年边界（含闰日）
    const calBase = new Date(2026, 0, 1, 12, 0, 0).getTime()
    assert.notEqual(formatExpiry('2125-12-25', calBase).text, '永久')
    assert.notEqual(formatExpiry('2125-12-31', calBase).text, '永久')
    assert.equal(formatExpiry('2126-01-01', calBase).text, '永久')
    assert.equal(formatExpiry('2150-01-01', now).text, '永久')
    assert.equal(
      remainingValueCNY(
        { price: 100, currency: 'CNY', expire_date: '2150-01-01' },
        DEFAULT_EXCHANGE_RATES,
        now
      ),
      100
    )
    assert.equal(
      remainingValueCNY(
        { price: 100, currency: 'CNY', tags: '白嫖中' },
        DEFAULT_EXCHANGE_RATES,
        now
      ),
      0
    )
    assert.equal(
      remainingValueCNY(
        { price: 100, currency: 'CNY', billing_cycle: 'unknown', expire_date: '2026-01-02' },
        DEFAULT_EXCHANGE_RATES,
        now
      ),
      0
    )
  })

  it('rejects empty and boolean exchange rate responses and invalid dates/currencies', () => {
    assert.equal(sanitizeExchangeRates({}), null)
    assert.equal(sanitizeExchangeRates({ CNY: 1 }), null)
    assert.equal(sanitizeExchangeRates({ USD: true }), null)
    const ok = sanitizeExchangeRates({ USD: 0.14 })
    assert.ok(ok)
    assert.equal(ok.USD, 0.14)
    assert.equal(ok.CNY, 1)

    // 非法日历日期不得进位成有效日期
    const invalidExp = formatExpiry('2026-02-32')
    assert.equal(invalidExp.daysLeft, null)
    assert.equal(
      remainingValueCNY({
        price: 100,
        currency: 'CNY',
        billing_cycle: 'year',
        expire_date: '2026-02-32',
      }),
      0
    )

    // 未知币种显示原符号但不得静默按 1:1 人民币计入财务
    assert.equal(formatPrice('10', 'USDT', 'month'), 'USDT10/月')
    assert.equal(sumTotalValueCNY([{ price: '10', currency: 'USDT' }]), 0)
  })

  it('formats fractional bytes and non-finite inputs safely', () => {
    assert.equal(formatBytes(0.5), '0.5 B')
    assert.equal(formatBytes(0), '0 B')
    assert.equal(formatBytes(Number.POSITIVE_INFINITY), '-')
    assert.equal(formatBytes(Number.NaN), '-')
    assert.equal(formatPercentSmart(0), '0%')
    assert.equal(formatPercentSmart(0.3), '<1%')
    assert.equal(formatPercentSmart(0.3, { minDecimals: 1 }), '0.3%')
    assert.equal(formatPercentSmart(3.46), '3.5%')
    assert.equal(formatPercentSmart(39.4), '39%')

    // 字符串时间戳与秒级时间戳均可正确解析运行时间
    const now = 1_760_000_000_000
    const eighteenDaysAgoMs = now - (18 * 86400 + 2 * 3600) * 1000
    assert.equal(formatUptime(String(eighteenDaysAgoMs), now), '18天 2小时')
    assert.equal(
      formatUptime(Math.floor(eighteenDaysAgoMs / 1000), now),
      '18天 2小时'
    )
  })
})
