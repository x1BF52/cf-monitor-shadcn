import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildCarrierBuckets,
  buildServerCarriers,
  combineBucketLevel,
  latencyTextLevel,
  lossLevel,
  parsePingScalar,
} from '../src/lib/three-net.ts'
import type { Server } from '../src/lib/types.ts'

describe('three-net status strip logic', () => {
  it('classifies ping scalars including false (disabled) and null (timeout)', () => {
    assert.deepEqual(parsePingScalar(false, true), { kind: 'disabled', value: null })
    assert.deepEqual(parsePingScalar('false', true), { kind: 'disabled', value: null })
    assert.deepEqual(parsePingScalar(null, true), { kind: 'timeout', value: null })
    assert.deepEqual(parsePingScalar(undefined, false), { kind: 'none', value: null })
    assert.deepEqual(parsePingScalar(59.4, true), { kind: 'ok', value: 59.4 })
    assert.deepEqual(parsePingScalar('102', true), { kind: 'ok', value: 102 })
  })

  it('reserves warn/bad bar colors for actual packet loss and keeps reachable high-latency calm', () => {
    assert.equal(latencyTextLevel(50), 'excellent')
    assert.equal(latencyTextLevel(150), 'good')
    // 500ms 可达高延迟文字仍保持冷静 good，不标黄
    assert.equal(latencyTextLevel(500), 'good')

    assert.equal(lossLevel(0), 'excellent')
    assert.equal(lossLevel(5), 'warn')
    assert.equal(lossLevel(16), 'bad')

    // 高延迟但 0% 丢包 -> good（淡灰蓝，不爆红）
    assert.equal(combineBucketLevel(323, 0), 'good')
    // 低延迟 0% 丢包 -> excellent（柔绿）
    assert.equal(combineBucketLevel(65, 0), 'excellent')
    // 低延迟 + 轻微丢包 -> warn（柔和琥珀）
    assert.equal(combineBucketLevel(65, 3), 'warn')
    // 低延迟 + 高丢包 -> bad（柔和红）
    assert.equal(combineBucketLevel(101, 16), 'bad')
    // 均缺失 -> empty
    assert.equal(combineBucketLevel(null, null), 'empty')
  })

  it('hides disabled carriers, aligns slightly offset ping/loss timestamps, and syncs live scalar loss', () => {
    const base = 1_700_000_100_000
    const bucketMs = 360_000 // 2h / 20 = 6min
    const server: Server = {
      id: 'hk-1',
      name: 'Hytron-E5',
      ping_ct: 314,
      loss_ct: 16,
      ping_cu: 483,
      loss_cu: 0,
      ping_cm: 101,
      loss_cm: 16,
      ping_bd: false, // disabled!
      ping: [
        { ts: base - bucketMs * 2, ct: 300, cu: 470, cm: 98 },
        { ts: base - bucketMs, ct: 310, cu: 480, cm: 100 },
        { ts: base, ct: 314, cu: 483, cm: 101 },
      ],
      loss: [
        // 故意比 ping 偏移 5 秒，验证最近桶对齐
        { ts: base - bucketMs + 5_000, ct: 12, cu: 0, cm: 0 },
        { ts: base - 2_000, ct: 0, cu: 0, cm: 0 },
      ],
    }

    const carriers = buildServerCarriers(
      server,
      { ct: '电信', cu: '联通', cm: '移动', bd: 'BGP' },
      { bucketCount: 20, windowHours: 2 }
    )
    assert.equal(carriers.length, 3)
    assert.equal(
      carriers.some((c) => c.key === 'bd'),
      false
    )

    const ctBuckets = buildCarrierBuckets(server.ping, server.loss, 'ct', {
      bucketCount: 20,
      windowHours: 2,
      livePing: 314,
      liveLoss: 16,
    })
    assert.equal(ctBuckets.length, 20)
    // 倒数第二格 12% 丢包对齐到同一桶 -> bad
    assert.equal(ctBuckets[18]?.level, 'bad')
    assert.equal(ctBuckets[18]?.loss, 12)
    // 最后一格同步了实时 16% 丢包 -> bad
    assert.equal(ctBuckets[19]?.level, 'bad')
    assert.equal(ctBuckets[19]?.loss, 16)

    // 联通 483ms 但 0% 丢包 -> 保持克制 good（不爆红）
    const cuCarrier = carriers.find((c) => c.key === 'cu')
    assert.equal(cuCarrier?.buckets[19]?.level, 'good')

    // 实时超时桶应显式标记 timeout: true，避免 tooltip 仅展示过时旧延迟
    const timeoutBuckets = buildCarrierBuckets(server.ping, server.loss, 'ct', {
      bucketCount: 20,
      windowHours: 2,
      liveTimeout: true,
    })
    assert.equal(timeoutBuckets[19]?.level, 'bad')
    assert.equal(timeoutBuckets[19]?.timeout, true)
  })
})
