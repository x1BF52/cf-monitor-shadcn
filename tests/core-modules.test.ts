import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { resolveApiBases } from '../src/lib/api.ts'
import { analyzeOutages } from '../src/lib/outages.ts'
import { initPreferences, sanitizePreferences } from '../src/lib/preferences.ts'
import { resolveVisibilityPolicy } from '../src/lib/visibility.ts'

describe('outages, preferences, api & visibility', () => {
  it('returns insufficient status for empty history', () => {
    const t0 = 1_700_000_000_000
    const res = analyzeOutages([], t0 - 3_600_000, t0)
    assert.equal(res.status, 'insufficient')
    assert.equal(res.outages.length, 0)
  })

  it('does not flag false ongoing outage when node is confirmed live-online', () => {
    const t0 = 1_700_000_000_000
    // 历史最后一条在 10 分钟前（页面停留 10 分钟未刷新历史），但 WS 确认节点在线
    const rows = [
      { timestamp: t0 - 900_000 },
      { timestamp: t0 - 840_000 },
      { timestamp: t0 - 780_000 },
      { timestamp: t0 - 600_000 },
    ]
    const liveRes = analyzeOutages(rows, t0 - 900_000, t0, {
      isLiveOnline: true,
      snapshotEnd: t0 - 600_000,
    })
    assert.equal(liveRes.status, 'ok')
    assert.equal(liveRes.outages.length, 0)

    const offlineRes = analyzeOutages(rows, t0 - 900_000, t0, {
      isLiveOnline: false,
    })
    assert.equal(offlineRes.outages.length, 1)
    assert.equal(offlineRes.outages[0]?.ongoing, true)
  })

  it('handles even-length median gaps and deduplicates timestamps', () => {
    const t0 = 1_700_000_000_000
    const rows = [
      { timestamp: t0 - 1_800_000 },
      { timestamp: t0 - 1_800_000 }, // duplicate
      { timestamp: t0 - 1_740_000 },
      { timestamp: t0 - 1_680_000 },
      { timestamp: t0 - 1_200_000 }, // 8min outage
      { timestamp: t0 - 1_140_000 },
      { timestamp: t0 - 60_000 }, // 18min outage
    ]
    const res = analyzeOutages(rows, t0 - 1_800_000, t0, { isLiveOnline: true })
    assert.equal(res.outages.length, 2)
    assert.equal(res.outages[0]?.ongoing, false)
    assert.equal(res.outages[1]?.ongoing, false)

    // 首条采样在窗口开始很久之后时，不把首条采样前误判为断线
    const midWindow = analyzeOutages(
      [
        { timestamp: t0 - 120_000 },
        { timestamp: t0 - 60_000 },
      ],
      t0 - 7 * 24 * 3_600_000,
      t0,
      { isLiveOnline: true }
    )
    assert.equal(midWindow.outages.length, 0)
  })

  it('handles disabled localStorage without throwing and validates preference enums', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: storage disabled')
      },
    })
    try {
      const init = initPreferences()
      assert.equal(init.hasStored, false)
      assert.equal(init.prefs.mode, 'system')
      assert.equal(init.prefs.surface, 'solid')
    } finally {
      if (original) {
        Object.defineProperty(globalThis, 'localStorage', original)
      } else {
        delete (globalThis as Record<string, unknown>).localStorage
      }
    }

    const sanitized = sanitizePreferences({
      mode: 'hacked',
      view: 'table',
      surface: 'glass',
      accent: 'invalid-color',
    })
    assert.equal(sanitized.mode, 'system')
    assert.equal(sanitized.view, 'table')
    assert.equal(sanitized.surface, 'glass')
    assert.equal(sanitized.accent, '')
  })

  it('resolves malformed apiBase safely and derives visibility policy consistently', () => {
    assert.deepEqual(resolveApiBases(',,,', 'https://example.com'), [
      'https://example.com',
    ])
    assert.deepEqual(
      resolveApiBases(' https://a.test/ , https://b.test/// ', 'https://fallback.test'),
      ['https://a.test', 'https://b.test']
    )

    const policy = resolveVisibilityPolicy({
      show_price: false,
      show_expire: true,
      show_tf: false,
      show_three_net_details: false,
    })
    assert.equal(policy.showPrice, false)
    assert.equal(policy.showExpire, true)
    assert.equal(policy.showValue, false)
    assert.equal(policy.showTraffic, false)
    assert.equal(policy.showThreeNet, false)
  })
})
