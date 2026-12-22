import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  applyLatestReportUpdates,
  mergeHistoryPoints,
  normalizeConfig,
  normalizeHistoryPoints,
  normalizeServer,
  normalizeServersResponse,
  resolveAccessState,
  sampleToHistoryPoint,
} from '../src/lib/protocol.ts'
import {
  buildLiveCarriers,
  buildServerCarriers,
  selectCompactCarriers,
} from '../src/lib/three-net.ts'
import type { ApiConfig, Server } from '../src/lib/types.ts'

describe('protocol normalization, 8-probe model & access gate', () => {
  it('normalizes stringified HTTP numbers so summaries never concatenate strings', () => {
    const raw = {
      id: 'n1',
      name: 'Node 1',
      cpu: '12.5',
      net_rx: '1024',
      net_tx: '2048',
      net_in_speed: '512',
      cpu_cores: '4',
      disk: { read_bps: '100', write_bps: '200' },
      ping_node_1: '45',
      loss_node_1: '0',
    } as unknown as Server

    const norm = normalizeServer(raw)
    assert.equal(norm.cpu, 12.5)
    assert.equal(norm.net_rx, 1024)
    assert.equal(norm.net_tx, 2048)
    assert.equal(norm.net_in_speed, 512)
    assert.equal(norm.cpu_cores, 4)
    assert.equal(norm.disk?.read_bps, 100)
    assert.equal(norm.ping_node_1, 45)

    const hist = normalizeHistoryPoints([
      { timestamp: '1700000000000', cpu: '23.4', ping_node_2: '88', loss_node_2: '2.5' },
      { timestamp: 'bad' },
    ])
    assert.equal(hist.length, 1)
    assert.equal(hist[0]?.timestamp, 1700000000000)
    assert.equal(hist[0]?.cpu, 23.4)
    assert.equal(hist[0]?.ping_node_2, 88)
    assert.equal(hist[0]?.loss_node_2, 2.5)
  })

  it('merges latestReportUpdates onto HTTP snapshot when samples are newer', () => {
    const res = normalizeServersResponse({
      servers: [
        {
          id: 's1',
          name: 'HK',
          cpu: 5,
          net_in_speed: 100,
          last_updated: 10_000,
        },
      ],
      stats: { total: 1, online: 1, offline: 0 },
      latestReportUpdates: [
        {
          serverId: 's1',
          reportTs: 12_000,
          samples: [
            { ts: 9_000, data: { cpu: 99 } }, // older, ignored
            { ts: 11_000, data: { cpu: 18, net_in_speed: 400 } },
            { ts: 12_000, data: { cpu: 22, net_in_speed: 800 } },
          ],
        },
      ],
    })
    assert.equal(res.servers[0]?.cpu, 22)
    assert.equal(res.servers[0]?.net_in_speed, 800)
    assert.equal(res.servers[0]?.last_updated, 12_000)

    // 空更新保持原数组不变
    const unchanged = applyLatestReportUpdates(res.servers, [])
    assert.equal(unchanged, res.servers)
  })

  it('supports 8-probe lines while hiding disabled node_1..4 and prioritizing abnormal lines in compact view', () => {
    const server: Server = {
      id: 's-8',
      name: 'Multi-Probe',
      ping_ct: 35,
      loss_ct: 0,
      ping_cu: 45,
      loss_cu: 0,
      ping_cm: 55,
      loss_cm: 0,
      ping_bd: 40,
      loss_bd: 0,
      ping_node_1: 120,
      loss_node_1: 5, // abnormal!
      ping_node_2: null, // timeout!
      loss_node_2: 100,
      ping_node_3: false, // disabled -> hidden
      ping_node_4: false, // disabled -> hidden
    }
    const netNames = {
      ct: '电信',
      cu: '联通',
      cm: '移动',
      bd: 'BGP',
      node_1: 'CF',
      node_2: 'JP',
      node_3: 'Node 3',
      node_4: 'Node 4',
    }

    const live = buildLiveCarriers(server, netNames)
    assert.equal(live.length, 6)
    assert.deepEqual(
      live.map((c) => c.label),
      ['电信', '联通', '移动', 'BGP', 'CF', 'JP']
    )

    const compact = selectCompactCarriers(live, 4)
    assert.equal(compact.hiddenCount, 2)
    // 异常的 CF 和 JP 必须优先排进可见的 4 格
    assert.deepEqual(
      compact.visible.map((c) => c.label),
      ['CF', 'JP', '电信', '联通']
    )

    const full = buildServerCarriers(server, netNames)
    assert.equal(full.length, 6)
  })

  it('resolves access gate state cleanly for public, private, and turnstile modes', () => {
    const baseCfg = {
      version: '2.8.8 Beta3',
      is_public: true,
      authorization: false,
      turnstile_enabled: false,
      turnstile_login_enabled: false,
      turnstile_site_key: '',
      custom_ct_name: '电信',
      custom_cu_name: '联通',
      custom_cm_name: '移动',
      custom_bd_name: 'BGP',
      site_title: 'Test',
      display_mode: 'bar',
      preferred_theme: 'light',
      default_language: 'auto',
      theme_options: {},
      verified: false,
      turnstile_verified: null,
      frontend_ws_timeout_minutes: 0,
      long_history_points: 120,
      latency_window: { points: 20, hours: 2 },
    } satisfies ApiConfig

    assert.equal(resolveAccessState(null, true), 'checking')
    assert.equal(resolveAccessState(null, false), 'ready')
    assert.equal(resolveAccessState(baseCfg, false), 'ready')
    assert.equal(
      resolveAccessState({ ...baseCfg, is_public: false, authorization: false }, false),
      'login-required'
    )
    assert.equal(
      resolveAccessState({ ...baseCfg, is_public: false, authorization: true }, false),
      'ready'
    )
    assert.equal(
      resolveAccessState({ ...baseCfg, turnstile_enabled: true, verified: false }, false),
      'verification-required'
    )
    assert.equal(
      resolveAccessState({ ...baseCfg, turnstile_enabled: true, verified: true }, false),
      'ready'
    )

    const pt = sampleToHistoryPoint(1_700_000_000_000, {
      cpu: 15,
      ping_node_1: null,
      ping_node_2: false,
    })
    assert.equal(pt?.timestamp, 1_700_000_000_000)
    assert.equal(pt?.cpu, 15)
    assert.equal(pt?.ping_node_1, null)
    assert.equal(pt?.ping_node_2, false)
    assert.equal('ram_used' in (pt ?? {}), false)
    assert.equal(sampleToHistoryPoint(0, { cpu: 15 }), null)
    assert.equal(sampleToHistoryPoint(1_700_000_000_000, {}), null)

    // 合并历史点：同时间戳字段级合并绝不抹掉已有字段，且支持顺序快路径与窗口裁剪
    const merged = mergeHistoryPoints(
      [
        { timestamp: 1000, cpu: 10, ram_used: 512 },
        { timestamp: 2000, cpu: 20, ram_used: 1024 },
      ],
      [
        { timestamp: 2000, cpu: 25 },
        { timestamp: 3000, cpu: 30, ram_used: 1536 },
      ],
      1500
    )
    assert.deepEqual(merged, [
      { timestamp: 2000, cpu: 25, ram_used: 1024 },
      { timestamp: 3000, cpu: 30, ram_used: 1536 },
    ])

    // 非法原始数值会被清理，避免 ...raw 透传进算术运算产生字符串拼接
    const cleaned = normalizeServer({
      id: 'bad-num',
      name: 'BadNum',
      net_rx: 'oops',
      cpu: 'NaN',
      cpu_cores: 'invalid',
    } as unknown as Server)
    assert.equal(cleaned.net_rx, undefined)
    assert.equal(cleaned.cpu, undefined)
    assert.equal(cleaned.cpu_cores, undefined)

    // /api/config D1 字符串/数字布尔归一化
    const normCfg = normalizeConfig({
      ...baseCfg,
      is_public: '0' as unknown as boolean,
      authorization: 0 as unknown as boolean,
      turnstile_enabled: '1' as unknown as boolean,
      frontend_ws_timeout_minutes: '15' as unknown as number,
    })
    assert.equal(normCfg.is_public, false)
    assert.equal(normCfg.authorization, false)
    assert.equal(normCfg.turnstile_enabled, true)
    assert.equal(normCfg.frontend_ws_timeout_minutes, 15)
    assert.equal(resolveAccessState(normCfg, false), 'login-required')
  })
})
