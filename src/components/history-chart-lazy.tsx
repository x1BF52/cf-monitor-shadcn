import * as React from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import type { NetNames } from '@/lib/three-net'
import type { HistoryPoint } from '@/lib/types'

const LazyHistoryChart = React.lazy(() =>
  import('@/components/history-chart').then((m) => ({
    default: m.HistoryChart,
  }))
)

export function HistoryChartLazy(props: {
  history: HistoryPoint[]
  hours: number
  onHoursChange: (hours: number) => void
  loading: boolean
  error?: string | null
  onRetry?: () => void
  netNames?: NetNames
  authorized?: boolean
  showThreeNet?: boolean
  historyFetchedAt?: number | null
  expectedIntervalMs?: number
}) {
  return (
    <React.Suspense
      fallback={
        <div className="space-y-3 py-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-8 w-56 rounded-lg" />
            <Skeleton className="h-7 w-48 rounded-lg" />
          </div>
          <Skeleton className="h-56 w-full rounded-lg sm:h-64" />
        </div>
      }
    >
      <LazyHistoryChart {...props} />
    </React.Suspense>
  )
}
