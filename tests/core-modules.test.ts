import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { DEFAULT_EXCHANGE_RATES } from '../src/lib/finance.ts'
import { resolveApiBases } from '../src/lib/api.ts'
import { analyzeOutages, computeGapThreshold } from '../src/lib/outages.ts'
import { initPreferences, sanitizePreferences } from '../src/lib/preferences.ts'
import { sortServers } from '../src/lib/server-sort.ts'
import type { Server } from '../src/lib/types.ts'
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

    // sysConfig 未加载完成时受控字段默认闭合，避免直达详情页提前放行
    const unloaded = resolveVisibilityPolicy(undefined)
    assert.equal(unloaded.showPrice, false)
    assert.equal(unloaded.showExpire, false)
    assert.equal(unloaded.showValue, false)
    assert.equal(unloaded.showTraffic, false)
    assert.equal(unloaded.showThreeNet, false)

    // 兼容 D1 字符串布尔值 "0" / "1"
    const stringFlags = resolveVisibilityPolicy({
      show_price: '0' as unknown as boolean,
      show_expire: '1' as unknown as boolean,
      show_tf: '0' as unknown as boolean,
      show_three_net_details: '1' as unknown as boolean,
    })
    assert.equal(stringFlags.showPrice, false)
    assert.equal(stringFlags.showExpire, true)
    assert.equal(stringFlags.showTraffic, false)
    assert.equal(stringFlags.showThreeNet, true)
  })

  it('handles single-sample insufficient status, long-window aggregation gap, and separated traffic sorting', () => {
    const t0 = 1_700_000_000_000
    // 单个采样点且在线：无法得出“全窗口无断线”结论，返回 insufficient
    const singleLive = analyzeOutages([{ timestamp: t0 - 60_000 }], t0 - 3_600_000, t0, {
      isLiveOnline: true,
    })
    assert.equal(singleLive.status, 'insufficient')

    // 节点离线且观察时钟推进超过阈值：应检出 ongoing 断线；但若受限于本地断连的 snapshotEnd，则不误报
    const pts = [
      { timestamp: t0 - 900_000 },
      { timestamp: t0 - 840_000 },
      { timestamp: t0 - 780_000 },
    ]
    const liveDrop = analyzeOutages(pts, t0 - 3_600_000, t0, {
      isLiveOnline: false,
    })
    assert.equal(liveDrop.status, 'ok')
    assert.equal(liveDrop.outages.length, 1)
    assert.equal(liveDrop.outages[0]?.ongoing, true)

    const cappedBySnapshot = analyzeOutages(pts, t0 - 3_600_000, t0, {
      isLiveOnline: false,
      snapshotEnd: t0 - 750_000,
    })
    assert.equal(cappedBySnapshot.status, 'ok')
    assert.equal(cappedBySnapshot.outages.length, 0)

    // 长周期聚合间隔（5分钟）大于 Agent 上报间隔（30秒）时，不应被误判为断线
    const aggPoints = [
      t0 - 1_200_000,
      t0 - 900_000,
      t0 - 600_000,
      t0 - 300_000,
      t0,
    ]
    assert.equal(computeGapThreshold(aggPoints, 30_000), 900_000)

    // 表格流量排序：有配额按百分比独立排在前面，无限流量按字节排在后面，绝不混排
    const servers: Server[] = [
      {
        id: 'unlimited-small',
        name: 'Unlimited 1MB',
        net_rx_monthly: 1024 * 1024,
        net_tx_monthly: 0,
      },
      {
        id: 'quota-99',
        name: 'Quota 99%',
        traffic_limit: '100',
        net_rx_monthly: 99 * 1024 ** 3,
        net_tx_monthly: 0,
      },
      {
        id: 'quota-20',
        name: 'Quota 20%',
        traffic_limit: '100',
        net_rx_monthly: 20 * 1024 ** 3,
        net_tx_monthly: 0,
      },
      {
        id: 'unlimited-big',
        name: 'Unlimited 50GB',
        net_rx_monthly: 50 * 1024 ** 3,
        net_tx_monthly: 0,
      },
    ]
    const onlineMap = new Map(servers.map((s) => [s.id, true]))
    const desc = sortServers(servers, 'traffic', 'desc', onlineMap, DEFAULT_EXCHANGE_RATES)
    assert.deepEqual(
      desc.map((s) => s.id),
      ['quota-99', 'quota-20', 'unlimited-big', 'unlimited-small']
    )
    const asc = sortServers(servers, 'traffic', 'asc', onlineMap, DEFAULT_EXCHANGE_RATES)
    assert.deepEqual(
      asc.map((s) => s.id),
      ['quota-20', 'quota-99', 'unlimited-small', 'unlimited-big']
    )
  })
})
