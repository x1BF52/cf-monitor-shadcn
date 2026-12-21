import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export function DetailSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8">
      {/* 无框页头骨架 */}
      <div className="mb-5 flex items-center justify-between gap-3 py-1 sm:mb-6">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <Skeleton className="size-8 rounded-md sm:size-9" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-48" />
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Skeleton className="size-8 rounded-md sm:size-9" />
          <Skeleton className="size-8 rounded-md sm:size-9" />
          <Skeleton className="size-8 rounded-md sm:size-9" />
        </div>
      </div>

      <div className="space-y-4">
        {/* 无框规格带骨架 */}
        <div className="flex flex-wrap gap-x-6 gap-y-2.5 px-0.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-1">
              <Skeleton className="h-2.5 w-10" />
              <Skeleton className="h-3.5 w-20" />
            </div>
          ))}
        </div>

        {/* 合并后的实时概览卡骨架 */}
        <Card className="gap-0 py-4 shadow-none">
          <CardContent className="space-y-4 px-4 sm:px-5">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1.5">
                  <div className="flex justify-between">
                    <Skeleton className="h-3 w-10" />
                    <Skeleton className="h-3.5 w-10" />
                  </div>
                  <Skeleton className="h-[3px] w-full rounded-full" />
                  <Skeleton className="h-2.5 w-24" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-4 border-t border-border/60 pt-3.5 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1">
                  <Skeleton className="h-2.5 w-14" />
                  <Skeleton className="h-3.5 w-24" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* 历史指标骨架 */}
        <Card className="shadow-none">
          <CardHeader className="pb-0">
            <Skeleton className="h-4 w-16" />
          </CardHeader>
          <CardContent>
            <div className="mb-4 flex flex-wrap justify-between gap-2">
              <div className="flex gap-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-8 w-12 rounded-md" />
                ))}
              </div>
              <div className="flex gap-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-8 w-12 rounded-md" />
                ))}
              </div>
            </div>
            <Skeleton className="h-60 w-full rounded-lg" />
          </CardContent>
        </Card>

        {/* 断线单行条骨架 */}
        <Card className="gap-0 py-3.5 shadow-none">
          <CardContent className="flex items-center justify-between px-4 sm:px-5">
            <Skeleton className="h-3.5 w-48" />
            <Skeleton className="h-3 w-20" />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
