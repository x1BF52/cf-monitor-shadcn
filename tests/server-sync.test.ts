import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  applySampleIfNewer,
  mergeServerListSnapshot,
  mergeServerSnapshot,
  parseWsBatchUpdate,
  sanitizeSamplePatch,
} from '../src/lib/server-sync.ts'
import type { Server } from '../src/lib/types.ts'

function makeServer(overrides: Partial<Server> = {}): Server {
  return {
    id: 'srv-1',
    name: 'Tokyo-1',
    cpu: 10,
    ram_used: 512,
    ram_total: 1024,
    last_updated: 1_000,
    ...overrides,
  }
}

describe('server-sync', () => {
  it('validates WS batchUpdate payloads safely', () => {
    assert.equal(parseWsBatchUpdate(null), null)
    assert.equal(parseWsBatchUpdate({ type: 'batchUpdate' }), null)
    assert.equal(parseWsBatchUpdate({ type: 'other', updates: [] }), null)

    const valid = parseWsBatchUpdate({
      type: 'batchUpdate',
      ts: 2000,
      updates: [
        { serverId: 'srv-1', samples: [{ ts: 2000, data: { cpu: 42 } }] },
        { serverId: '', samples: [{ ts: 2000, data: { cpu: 99 } }] },
        { serverId: 'srv-2', samples: 'invalid' },
      ],
    })
    assert.ok(valid)
    assert.equal(valid.updates.length, 2)
    assert.equal(valid.updates[0]?.serverId, 'srv-1')
    assert.equal(valid.updates[1]?.serverId, '')
  })

  it('sanitizes non-finite numbers and stringified numbers', () => {
    const patch = sanitizeSamplePatch({
      cpu: '35.5',
      ram_used: Number.NaN,
      net_in_speed: Number.POSITIVE_INFINITY,
      ping_ct: 120,
      ping_cu: null,
      ping_cm: false,
      load_avg: '0.12 0.10 0.08',
    })
    assert.equal(patch.cpu, 35.5)
    assert.equal('ram_used' in patch, false)
    assert.equal('net_in_speed' in patch, false)
    assert.equal(patch.ping_ct, 120)
    assert.equal(patch.ping_cu, null)
    assert.equal(patch.ping_cm, false)
    assert.equal(patch.load_avg, '0.12 0.10 0.08')
  })

  it('rejects out-of-order older WS samples and ignores empty/timestamp-less samples', () => {
    const current = makeServer({ cpu: 85, last_updated: 5_000 })
    const older = applySampleIfNewer(current, { ts: 4_000, data: { cpu: 12 } })
    assert.equal(older.changed, false)
    assert.equal(older.server.cpu, 85)

    // 空样本及仅含 timestamp 的虚假心跳均不得把离线节点误刷回在线
    const empty = applySampleIfNewer(current, { ts: 9_000, data: {} })
    assert.equal(empty.changed, false)
    assert.equal(empty.server.last_updated, 5_000)

    const tsOnly = applySampleIfNewer(current, {
      ts: 9_000,
      data: { timestamp: 9_000 },
    })
    assert.equal(tsOnly.changed, false)
    assert.equal(tsOnly.server.last_updated, 5_000)

    // 缺少有效时间戳的样本不得用客户端时间伪造心跳
    const noTs = applySampleIfNewer(current, { ts: 0, data: { cpu: 50 } })
    assert.equal(noTs.changed, false)
    assert.equal(noTs.server.last_updated, 5_000)

    const newer = applySampleIfNewer(current, { ts: 6_000, data: { cpu: 40 } })
    assert.equal(newer.changed, true)
    assert.equal(newer.server.cpu, 40)
    assert.equal(newer.server.last_updated, 6_000)
  })

  it('preserves newer WS dynamic metrics when an older HTTP snapshot arrives', () => {
    const wsState = makeServer({
      name: 'Old Name',
      cpu: 88,
      net_in_speed: 9999,
      last_updated: 10_000,
    })
    const staleHttp = makeServer({
      name: 'Renamed Server',
      price: '99',
      cpu: 5,
      net_in_speed: 100,
      last_updated: 8_000,
    })

    const merged = mergeServerSnapshot(wsState, staleHttp)
    assert.equal(merged.name, 'Renamed Server')
    assert.equal(merged.price, '99')
    assert.equal(merged.cpu, 88)
    assert.equal(merged.net_in_speed, 9999)
    assert.equal(merged.last_updated, 10_000)
  })

  it('merges server lists cleanly while accepting newer HTTP snapshots', () => {
    const prev = [makeServer({ id: 'a', cpu: 90, last_updated: 10_000 })]
    const incoming = [
      makeServer({ id: 'a', cpu: 20, last_updated: 12_000 }),
      makeServer({ id: 'b', name: 'New', cpu: 5, last_updated: 12_000 }),
    ]
    const merged = mergeServerListSnapshot(prev, incoming)
    assert.equal(merged.length, 2)
    assert.equal(merged[0]?.cpu, 20)
    assert.equal(merged[1]?.id, 'b')
  })
})
