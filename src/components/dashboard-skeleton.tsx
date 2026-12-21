import { Footer } from '@/components/footer'
import { ServerCardCompactSkeleton } from '@/components/server-card-compact'
import { ServerCardSkeleton } from '@/components/server-card-skeleton'
import { SummaryBar } from '@/components/summary-bar'
import { TableSkeleton } from '@/components/table-skeleton'
import { Skeleton } from '@/components/ui/skeleton'
import type { ViewMode } from '@/components/view-switcher'

export function DashboardSkeleton({ view = 'compact' }: { view?: ViewMode }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8">
      {/* 无框页头骨架 */}
      <div className="mb-5 flex items-center justify-between gap-4 py-1 sm:mb-6">
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-lg" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="size-9 rounded-md" />
          ))}
        </div>
      </div>

      {/* 4 格概览卡骨架 */}
      <SummaryBar
        total={0}
        online={0}
        speedIn={0}
        speedOut={0}
        netRx={0}
        netTx={0}
        avgCpu={0}
        connection="connecting"
        loading
      />

      {/* 工具栏 */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
        <Skeleton className="h-9 w-40 rounded-lg" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-44 rounded-md" />
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
      </div>

      {/* 内容区 */}
      {view === 'table' ? (
        <div className="mt-4">
          <TableSkeleton />
        </div>
      ) : view === 'compact' ? (
        <div className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <ServerCardCompactSkeleton key={i} />
          ))}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <ServerCardSkeleton
              key={i}
              variant={view === 'ring' ? 'ring' : 'grid'}
            />
          ))}
        </div>
      )}

      <Footer loading />
    </div>
  )
}
