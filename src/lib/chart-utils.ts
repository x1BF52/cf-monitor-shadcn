import { computeGapThreshold } from './outages.ts'

export function formatSpeedAxis(v: number): string {
  if (!Number.isFinite(v) || v === 0) return '0'
  const abs = Math.abs(v)
  if (abs < 1024) return `${Math.round(v)}B/s`
  const units = ['K/s', 'M/s', 'G/s', 'T/s']
  const i = Math.max(
    0,
    Math.min(Math.floor(Math.log(abs) / Math.log(1024)) - 1, units.length - 1)
  )
  const value = v / Math.pow(1024, i + 1)
  const rounded =
    Math.abs(value) < 10 ? Number(value.toFixed(1)) : Math.round(value)
  return `${rounded}${units[i] ?? 'K/s'}`
}

export function formatLossAxis(v: number, maxVal: number): string {
  if (!Number.isFinite(v)) return ''
  if (v === 0) return '0%'
  if (maxVal > 0 && maxVal <= 5) {
    return `${Number(v.toFixed(1))}%`
  }
  return `${Math.round(v)}%`
}

// 按 1024 进制生成严格递增且覆盖 maxBytesPerSec 的网速刻度，修复 0.2/1/2 B/s 重复刻度与 1023→1024 跳变
export function buildBinarySpeedTicks(maxBytesPerSec: number): number[] {
  if (!Number.isFinite(maxBytesPerSec) || maxBytesPerSec <= 0) {
    return [0, 256, 512, 768, 1024]
  }

  // < 1 KB/s 使用严格递增整数步长，避免 Math.round 产生 [0, 0, 1, 1] 重复刻度
  if (maxBytesPerSec < 1024) {
    const intSteps = [1, 2, 4, 8, 16, 32, 64, 128, 256]
    const step = intSteps.find((s) => s * 4 >= maxBytesPerSec) ?? 256
    const count = Math.max(1, Math.min(4, Math.ceil(maxBytesPerSec / step)))
    const ticks: number[] = []
    for (let i = 0; i <= count; i += 1) {
      ticks.push(i * step)
    }
    return ticks
  }

  let unit = 1024
  const units = [1024, 1024 ** 2, 1024 ** 3, 1024 ** 4]
  for (const u of units) {
    if (maxBytesPerSec >= u) unit = u
  }

  const scaled = maxBytesPerSec / unit
  const niceSteps = [
    0.25, 0.5, 1, 2, 2.5, 4, 5, 8, 10, 16, 20, 25, 32, 50, 64, 100, 128, 200,
    256, 512, 1024,
  ]
  const rawStep = scaled / 4
  const step = niceSteps.find((s) => s >= rawStep) ?? Math.ceil(rawStep)
  const top = Math.ceil(scaled / step) * step

  const ticks: number[] = []
  for (let v = 0; v <= top + step * 0.001; v += step) {
    const val = Math.round(v * unit)
    if (ticks.length === 0 || val > (ticks[ticks.length - 1] ?? -1)) {
      ticks.push(val)
    }
    if (ticks.length >= 6) break
  }

  const last = ticks[ticks.length - 1] ?? 0
  if (last < maxBytesPerSec) {
    ticks.push(Math.round((top + step) * unit))
  }
  return ticks
}

// 与 outages.ts 共享同一空档阈值，在真实断线处插入 null 断点行
export function insertGapBreaksWithThreshold<T extends { t: number }>(
  rows: T[],
  makeGap: (t: number) => T,
  expectedIntervalMs?: number
): T[] {
  if (rows.length < 2) return rows
  const timestamps = rows.map((r) => r.t)
  const threshold = computeGapThreshold(timestamps, expectedIntervalMs)

  const out: T[] = []
  for (let i = 0; i < rows.length; i += 1) {
    const curr = rows[i]
    if (!curr) continue
    const prev = rows[i - 1]
    if (prev && curr.t - prev.t > threshold) {
      out.push(makeGap(prev.t + 1))
    }
    out.push(curr)
  }
  return out
}

// 多序列独立极值保留降采样：
// 1. 保留每段首尾采样点
// 2. 在每个桶内，对每条可见序列分别保留最小值、最大值以及 null 缺测边界，避免主线峰值掩盖辅线尖刺
export function downsampleMultiSeries<T extends { t: number }>(
  rows: T[],
  seriesKeys: (keyof T)[],
  isGap: (row: T) => boolean,
  maxPoints = 600
): T[] {
  if (rows.length <= maxPoints || seriesKeys.length === 0) return rows

  const segments: { gap: boolean; rows: T[] }[] = []
  for (const row of rows) {
    if (isGap(row)) {
      segments.push({ gap: true, rows: [row] })
    } else {
      const last = segments[segments.length - 1]
      if (last && !last.gap) last.rows.push(row)
      else segments.push({ gap: false, rows: [row] })
    }
  }

  const totalReal = segments.reduce(
    (acc, s) => acc + (s.gap ? 0 : s.rows.length),
    0
  )
  const out: T[] = []

  for (const seg of segments) {
    if (seg.gap) {
      const gapRow = seg.rows[0]
      if (gapRow) out.push(gapRow)
      continue
    }
    const segLen = seg.rows.length
    const budget = Math.max(
      4,
      Math.round((segLen / Math.max(1, totalReal)) * maxPoints)
    )
    if (segLen <= budget) {
      out.push(...seg.rows)
      continue
    }

    // 按序列数分配桶数量，控制合并后的总点数接近预算
    const picksPerBucket = Math.min(6, seriesKeys.length * 2)
    const bucketCount = Math.max(1, Math.floor(budget / picksPerBucket))
    const bucketSize = Math.ceil(segLen / bucketCount)

    const picked = new Set<number>([0, segLen - 1])

    for (let i = 0; i < segLen; i += bucketSize) {
      const end = Math.min(i + bucketSize, segLen)
      for (const key of seriesKeys) {
        let minIdx = -1
        let maxIdx = -1
        let minVal = Infinity
        let maxVal = -Infinity
        let firstNullIdx = -1

        for (let j = i; j < end; j += 1) {
          const row = seg.rows[j]
          if (!row) continue
          const raw = row[key]
          const v =
            typeof raw === 'number' && Number.isFinite(raw) ? raw : null
          if (v === null) {
            if (firstNullIdx === -1) firstNullIdx = j
            continue
          }
          if (v < minVal) {
            minVal = v
            minIdx = j
          }
          if (v > maxVal) {
            maxVal = v
            maxIdx = j
          }
        }

        if (minIdx !== -1) picked.add(minIdx)
        if (maxIdx !== -1) picked.add(maxIdx)
        // 若桶内同时存在有效值和缺失值，保留缺失边界避免错误跨段连线
        if (firstNullIdx !== -1 && (minIdx !== -1 || maxIdx !== -1)) {
          picked.add(firstNullIdx)
        }
      }
    }

    const sortedIndices = Array.from(picked).sort((a, b) => a - b)
    for (const idx of sortedIndices) {
      const row = seg.rows[idx]
      if (row) out.push(row)
    }
  }

  return out
}
