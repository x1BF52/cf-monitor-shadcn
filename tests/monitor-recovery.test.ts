import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ONLINE_THRESHOLD_MS } from '../src/lib/format.ts'
import {
  initialRetryDelayMs,
  resolveHistoryAnalysisEnd,
  SERVER_VISIBILITY_TTL_MS,
  shouldRecoverSilentSocket,
  shouldRefreshServerSnapshot,
  syncHistorySnapshotTick,
  WS_SILENCE_CHECK_MS,
  WS_SILENCE_THRESHOLD_MS,
} from '../src/lib/monitor-recovery.ts'
import { analyzeOutages } from '../src/lib/outages.ts'

describe('monitor recovery and snapshot boundaries', () => {
  it('limits initial HTTP retries to four exponential delays', () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5].map((attempt) => initialRetryDelayMs(attempt)),
      [3_000, 6_000, 12_000, 24_000, null, null]
    )

    assert.equal(initialRetryDelayMs(-1), null)
    assert.equal(initialRetryDelayMs(0.5), null)
    assert.equal(initialRetryDelayMs(Number.NaN), null)

    assert.equal(initialRetryDelayMs(0, 500), 3_000)
    assert.equal(initialRetryDelayMs(1, 502), 6_000)
    assert.equal(initialRetryDelayMs(2, 503), 12_000)
    assert.equal(initialRetryDelayMs(3, 504), 24_000)
  })

  it('does not automatically retry HTTP client errors', () => {
    for (const status of [400, 401, 403, 404, 408, 429]) {
      assert.equal(initialRetryDelayMs(0, status), null)
    }
  })

  it('checks silent sockets before the existing offline threshold', () => {
    const openedAt = 1_700_000_000_000
    const lastFrameAt = openedAt + 30_000

    const state = {
      openedAt,
      lastFrameAt,
      latestReportAt: lastFrameAt,
      recoveredThrough: 0,
    }

    assert.ok(WS_SILENCE_THRESHOLD_MS + WS_SILENCE_CHECK_MS < ONLINE_THRESHOLD_MS)

    assert.equal(
      shouldRecoverSilentSocket({
        ...state,
        now: lastFrameAt + WS_SILENCE_THRESHOLD_MS - 1,
      }),
      false
    )

    assert.equal(
      shouldRecoverSilentSocket({
        ...state,
        now: lastFrameAt + WS_SILENCE_THRESHOLD_MS,
      }),
      true
    )

    assert.equal(
      shouldRecoverSilentSocket({
        ...state,
        now: lastFrameAt + WS_SILENCE_THRESHOLD_MS,
        lastFrameAt: lastFrameAt + 180_000,
      }),
      false
    )
  })

  it('does not repeatedly reconnect quiet sites or unchanged snapshots', () => {
    const openedAt = 1_700_000_000_000
    const now = openedAt + 600_000

    const base = {
      now,
      openedAt,
      lastFrameAt: openedAt,
      recoveredThrough: 0,
    }

    assert.equal(
      shouldRecoverSilentSocket({ ...base, latestReportAt: 0 }),
      false
    )
    assert.equal(
      shouldRecoverSilentSocket({ ...base, latestReportAt: openedAt - 3_600_000 }),
      false
    )
    assert.equal(
      shouldRecoverSilentSocket({ ...base, latestReportAt: openedAt - 15_000 }),
      true
    )
    assert.equal(
      shouldRecoverSilentSocket({
        ...base,
        latestReportAt: openedAt,
        recoveredThrough: openedAt,
      }),
      false
    )
    assert.equal(
      shouldRecoverSilentSocket({
        ...base,
        latestReportAt: openedAt + 60_000,
        recoveredThrough: openedAt,
      }),
      true
    )
    assert.equal(
      shouldRecoverSilentSocket({ ...base, latestReportAt: Number.NaN }),
      false
    )
    assert.equal(
      shouldRecoverSilentSocket({ ...base, latestReportAt: now + 3_600_000 }),
      false
    )
  })

  it('throttles only visibility-based server snapshot refreshes', () => {
    const fetchedAt = 1_700_000_000_000

    assert.equal(shouldRefreshServerSnapshot('visibility', 0, fetchedAt), true)
    assert.equal(
      shouldRefreshServerSnapshot(
        'visibility',
        fetchedAt,
        fetchedAt + SERVER_VISIBILITY_TTL_MS - 1
      ),
      false
    )
    assert.equal(
      shouldRefreshServerSnapshot(
        'visibility',
        fetchedAt,
        fetchedAt + SERVER_VISIBILITY_TTL_MS
      ),
      true
    )
    assert.equal(
      shouldRefreshServerSnapshot('manual', fetchedAt, fetchedAt + 1),
      true
    )
    assert.equal(
      shouldRefreshServerSnapshot('reconnect', fetchedAt, fetchedAt + 1),
      true
    )
    assert.equal(
      shouldRefreshServerSnapshot('visibility', fetchedAt, fetchedAt - 1),
      true
    )
  })

  it('settles an interrupted refresh tick without losing live history', () => {
    const data = [
      { timestamp: 1_000, cpu: 10 },
      { timestamp: 2_000, cpu: 25 },
    ]
    const snapshot = {
      key: 'node-1:1',
      tick: 0,
      data,
      fetchedAt: 2_000,
      error: null,
    }

    const settled = syncHistorySnapshotTick(snapshot, 'node-1:1', 1)
    assert.equal(settled.tick, 1)
    assert.equal(settled.data, data)
    assert.equal(settled.fetchedAt, 2_000)
    assert.equal(settled.error, null)
    assert.equal(snapshot.tick, 0)
    assert.equal(syncHistorySnapshotTick(settled, 'node-1:1', 1), settled)
    assert.equal(syncHistorySnapshotTick(settled, 'node-1:1', 0), settled)
    assert.equal(syncHistorySnapshotTick(settled, 'node-1:24', 2), settled)
  })

  it('anchors long history to its HTTP snapshot and keeps short windows live', () => {
    const fetchedAt = 1_700_000_000_000
    const liveEnd = fetchedAt + 4_200_000

    assert.equal(resolveHistoryAnalysisEnd(168, fetchedAt, liveEnd), fetchedAt)
    assert.equal(resolveHistoryAnalysisEnd(24, fetchedAt, liveEnd), liveEnd)
    assert.equal(resolveHistoryAnalysisEnd(1, fetchedAt, liveEnd), liveEnd)
    assert.equal(resolveHistoryAnalysisEnd(168, null, liveEnd), liveEnd)
    assert.equal(resolveHistoryAnalysisEnd(168, Number.NaN, liveEnd), liveEnd)
  })

  it('does not turn an old seven-day snapshot into a fabricated 70-minute outage', () => {
    const fetchedAt = 1_700_000_000_000
    const liveEnd = fetchedAt + 70 * 60_000
    const hours = 168

    const history = [
      { timestamp: fetchedAt - 15 * 60_000 },
      { timestamp: fetchedAt - 10 * 60_000 },
      { timestamp: fetchedAt - 5 * 60_000 },
      { timestamp: fetchedAt },
    ]

    const unbounded = analyzeOutages(
      history,
      liveEnd - hours * 3_600_000,
      liveEnd,
      { isLiveOnline: false, expectedIntervalMs: 30_000 }
    )
    assert.equal(unbounded.outages.length, 1)
    assert.equal(unbounded.outages[0]?.start, fetchedAt)
    assert.equal(unbounded.outages[0]?.end, liveEnd)

    const anchorNow = resolveHistoryAnalysisEnd(hours, fetchedAt, liveEnd)
    const bounded = analyzeOutages(
      history,
      anchorNow - hours * 3_600_000,
      anchorNow,
      { isLiveOnline: false, snapshotEnd: anchorNow, expectedIntervalMs: 30_000 }
    )
    assert.equal(bounded.status, 'ok')
    assert.equal(bounded.outages.length, 0)

    const historyWithGap = [
      { timestamp: fetchedAt - 50 * 60_000 },
      { timestamp: fetchedAt - 45 * 60_000 },
      { timestamp: fetchedAt - 40 * 60_000 },
      { timestamp: fetchedAt - 10 * 60_000 },
      { timestamp: fetchedAt - 5 * 60_000 },
      { timestamp: fetchedAt },
    ]
    const retained = analyzeOutages(
      historyWithGap,
      anchorNow - hours * 3_600_000,
      anchorNow,
      { isLiveOnline: false, snapshotEnd: anchorNow, expectedIntervalMs: 30_000 }
    )
    assert.equal(retained.outages.length, 1)
    assert.equal(retained.outages[0]?.ongoing, false)
    assert.equal(retained.outages[0]?.start, fetchedAt - 40 * 60_000)
    assert.equal(retained.outages[0]?.end, fetchedAt - 10 * 60_000)
  })
})
