import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildBinarySpeedTicks,
  downsampleMultiSeries,
  formatLossAxis,
  formatSpeedAxis,
  insertGapBreaksWithThreshold,
} from '../src/lib/chart-utils.ts'
import { isFreeServer } from '../src/lib/finance.ts'
import {
  filterDisplayTags,
  formatGpuInfo,
  formatGroupTag,
  formatLossPercent,
  formatSpeedCompact,
  getUsageTone,
  isFlagEnabled,
  normalizeRegionCode,
  normalizeServerGroup,
  parseBootTimeMs,
  parseServerTags,
  trafficPercentRaw,
} from '../src/lib/format.ts'
import { analyzeOutages } from '../src/lib/outages.ts'

describe('chart-utils & format regressions', () => {
  it('generates strictly increasing binary speed ticks without duplicates on tiny rates', () => {
    for (const maxRate of [0, 0.2, 1, 2, 10, 512, 1023, 1024, 1.9 * 1024 * 1024]) {
      const ticks = buildBinarySpeedTicks(maxRate)
      assert.ok(ticks.length >= 2, `expected >=2 ticks for ${maxRate}`)
      for (let i = 1; i < ticks.length; i += 1) {
        assert.ok(
          (ticks[i] ?? 0) > (ticks[i - 1] ?? -1),
          `ticks must strictly increase for ${maxRate}: ${ticks.join(',')}`
        )
      }
      assert.ok(
        (ticks[ticks.length - 1] ?? 0) >= maxRate,
        `top tick must cover maxRate ${maxRate}: ${ticks.join(',')}`
      )
    }

    const mbTicks = buildBinarySpeedTicks(1.9 * 1024 * 1024)
    assert.deepEqual(
      mbTicks.map((t) => formatSpeedAxis(t)),
      ['0', '512K/s', '1M/s', '1.5M/s', '2M/s']
    )
  })

  it('formats low packet loss axis with decimals and avoids duplicate 0%/1% ticks', () => {
    assert.equal(formatLossAxis(0, 1), '0%')
    assert.equal(formatLossAxis(0.5, 1), '0.5%')
    assert.equal(formatLossAxis(1, 1), '1%')
    assert.equal(formatLossAxis(25, 40), '25%')
  })

  it('keeps chart gap breaks 100% consistent with analyzeOutages threshold', () => {
    // 60s 正常采样间隔，中间出现 200s 空档（> 180s 阈值）
    const base = 1_700_000_000_000
    const timestamps = [
      base,
      base + 60_000,
      base + 120_000,
      base + 320_000,
      base + 380_000,
    ]
    const outages = analyzeOutages(
      timestamps.map((timestamp) => ({ timestamp })),
      base,
      base + 380_000,
      { isLiveOnline: true }
    )
    assert.equal(outages.outages.length, 1)

    const rows = timestamps.map((t) => ({ t, cpu: 10 as number | null }))
    const gapped = insertGapBreaksWithThreshold(rows, (t) => ({ t, cpu: null }))
    const gapRows = gapped.filter((r) => r.cpu === null)
    assert.equal(gapRows.length, 1)
  })

  it('preserves secondary series spikes during multi-series downsampling', () => {
    const base = 1_700_000_000_000
    const rows = Array.from({ length: 120 }, (_, i) => ({
      t: base + i * 60_000,
      netIn: 100 + (i % 10),
      netOut: i === 57 ? 95 : 1,
    }))
    const sampled = downsampleMultiSeries(
      rows,
      ['netIn', 'netOut'],
      (r) => r.netIn === null && r.netOut === null,
      30
    )
    assert.ok(
      sampled.some((r) => r.netOut === 95),
      'secondary series spike (netOut=95) must be preserved'
    )
    assert.equal(sampled[0]?.t, rows[0]?.t)
    assert.equal(sampled[sampled.length - 1]?.t, rows[rows.length - 1]?.t)
  })

  it('formats compact speeds cleanly, unifies 75/90 thresholds, and preserves over-quota percent', () => {
    assert.equal(formatSpeedCompact(0), '0B/s')
    assert.equal(formatSpeedCompact(128.6 * 1024 * 1024), '129M/s')
    assert.equal(formatSpeedCompact(12.34 * 1024 * 1024), '12.3M/s')
    assert.equal(getUsageTone(74.9), 'normal')
    assert.equal(getUsageTone(75), 'warning')
    assert.equal(getUsageTone(89.9), 'warning')
    assert.equal(getUsageTone(90), 'destructive')
    assert.equal(Math.round(trafficPercentRaw(1280, 1000)), 128)
  })

  it('parses D1 string boolean flags, JSON gpu_info arrays, and string boot_time accurately', () => {
    assert.equal(isFlagEnabled('1'), true)
    assert.equal(isFlagEnabled(1), true)
    assert.equal(isFlagEnabled('0'), false)
    assert.equal(isFlagEnabled(0), false)
    assert.equal(isFlagEnabled(''), false)

    assert.equal(
      formatGpuInfo('[{"name":"Microsoft Basic Render Driver","info":0,"id":"0"}]'),
      'Microsoft Basic Render Driver'
    )
    assert.equal(
      formatGpuInfo('[{"name":"RTX 4090","info":42,"id":"0"}]'),
      'RTX 4090 (42%)'
    )
    assert.equal(formatGpuInfo('[]'), '')
    assert.equal(parseBootTimeMs('1797656397822'), 1797656397822)
    assert.equal(parseBootTimeMs('1700000000'), 1700000000000)

    assert.equal(formatGroupTag(undefined), null)
    assert.equal(formatGroupTag(''), null)
    assert.equal(formatGroupTag('   '), null)
    assert.equal(formatGroupTag('Default'), null)
    assert.equal(formatGroupTag(' default '), null)
    assert.equal(formatGroupTag('DEFAULT'), null)
    assert.equal(formatGroupTag(' 自用 '), '自用')
    assert.equal(normalizeServerGroup(''), 'Default')
    assert.equal(normalizeServerGroup(' default '), 'Default')
    assert.equal(normalizeServerGroup('DEFAULT'), 'Default')
    assert.equal(normalizeServerGroup('  hi '), 'hi')
    assert.equal(normalizeRegionCode(' hk '), 'HK')
    assert.equal(formatLossPercent(0), '0%')
    assert.equal(formatLossPercent(0.01), '<0.1%')
    assert.equal(formatLossPercent(0.5), '0.5%')
    assert.equal(formatLossPercent(12), '12%')
    assert.deepEqual(parseServerTags('pay as you go, CN2，pay as you go;解锁'), [
      'pay as you go',
      'CN2',
      '解锁',
    ])
    assert.deepEqual(parseServerTags(''), [])
    assert.equal(isFreeServer({ tags: '香港，白嫖中' }), true)
    assert.equal(isFreeServer({ tags: '香港;白嫖中' }), true)
    assert.equal(isFreeServer({ tags: '香港,自用' }), false)
    assert.deepEqual(filterDisplayTags(['hi', 'pay as you go', 'HI'], 'hi'), [
      'pay as you go',
    ])
  })
})
