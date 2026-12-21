import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildCarrierBuckets,
  buildServerCarriers,
  combineBucketLevel,
  latencyLevel,
  lossLevel,
  parsePingScalar,
} from '../src/lib/three-net.ts'
import type { Server } from '../src/lib/types.ts'

describe('three-net status strip logic', () => {
  it('classifies ping scalars including false (disabled) probes', () => {
    assert.deepEqual(parsePingScalar(false), { kind: 'disabled', value: null })
    assert.deepEqual(parsePingScalar('false'), { kind: 'disabled', value: null })
    assert.deepEqual(parsePingScalar(null), { kind: 'none', value: null })
    assert.deepEqual(parsePingScalar(undefined), { kind: 'none', value: null })
    assert.deepEqual(parsePingScalar(59.4), { kind: 'ok', value: 59.4 })
    assert.deepEqual(parsePingScalar('102'), { kind: 'ok', value: 102 })
  })

  it('classifies latency, loss, and combined bucket health accurately', () => {
    assert.equal(latencyLevel(50), 'excellent')
    assert.equal(latencyLevel(102), 'good')
    assert.equal(latencyLevel(200), 'warn')
    assert.equal(latencyLevel(265), 'bad')

    assert.equal(lossLevel(0), 'excellent')
    assert.equal(lossLevel(5), 'warn')
    assert.equal(lossLevel(15), 'bad')

    // 低延迟但高丢包 -> bad 优先
    assert.equal(combineBucketLevel(45, 20), 'bad')
    // 低延迟 + 轻微丢包 -> warn 优先
    assert.equal(combineBucketLevel(45, 3), 'warn')
    // 0% 丢包 + 102ms -> good
    assert.equal(combineBucketLevel(102, 0), 'good')
    // 均缺失 -> empty
    assert.equal(combineBucketLevel(null, null), 'empty')
  })

  it('hides disabled carriers and aligns time buckets', () => {
    const base = 1_700_000_100_000
    const bucketMs = 360_000 // 2h / 20 = 6min
    const aligned = Math.floor(base / bucketMs) * bucketMs
    const server: Server = {
      id: 'jp-1',
      name: 'Oracle-tokyo',
      ping_ct: 102,
      loss_ct: 0,
      ping_cu: 265,
      loss_cu: 0,
      ping_cm: 59,
      loss_cm: 0,
      ping_bd: false, // disabled!
      ping: [
        { ts: aligned - bucketMs * 2, ct: 95, cu: 250, cm: 55 },
        { ts: aligned - bucketMs, ct: 105, cu: 260, cm: 60 },
        { ts: aligned, ct: 102, cu: 265, cm: 59 },
      ],
      loss: [
        { ts: aligned - bucketMs, ct: 12, cu: 0, cm: 0 },
        { ts: aligned, ct: 0, cu: 0, cm: 0 },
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
    })
    assert.equal(ctBuckets.length, 20)
    // 倒数第二格有 12% 丢包 -> bad
    assert.equal(ctBuckets[18]?.level, 'bad')
    assert.equal(ctBuckets[18]?.loss, 12)
    // 最后一格 102ms + 0% -> good
    assert.equal(ctBuckets[19]?.level, 'good')
    // 更早无样本格子 -> empty
    assert.equal(ctBuckets[0]?.level, 'empty')
  })
})
