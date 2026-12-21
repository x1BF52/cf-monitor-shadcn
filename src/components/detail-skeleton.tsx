import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export function DetailSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl px-3.5 py-3.5 sm:px-6 sm:py-6 lg:px-8">
      {/* 顶栏导航骨架 */}
      <div className="mb-3 flex items-center justify-between gap-2 py-0.5 sm:mb-4">
        <Skeleton className="h-8 w-16 rounded-md" />
        <div className="flex items-center gap-1">
          <Skeleton className="size-8 rounded-md sm:size-9" />
          <Skeleton className="size-8 rounded-md sm:size-9" />
          <Skeleton className="size-8 rounded-md sm:size-9" />
        </div>
      </div>

      {/* 独立节点标题骨架 */}
      <div className="mb-4 space-y-2 px-0.5 sm:mb-5">
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-4 w-6 rounded-xs" />
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-5 w-14 rounded-full" />
        </div>
        <Skeleton className="h-3.5 w-60" />
      </div>

      <div className="space-y-4">
        {/* 实时资源与总容量卡骨架 */}
        <Card className="gap-0 py-4 shadow-none">
          <CardContent className="px-4 sm:px-5">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 sm:grid-cols-4 sm:gap-x-6">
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
          </CardContent>
        </Card>

        {/* 系统与硬件 + 运行与网络双栏骨架 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {Array.from({ length: 2 }).map((_, idx) => (
            <Card key={idx} className="gap-0 py-4 shadow-none">
              <CardContent className="space-y-2.5 px-4 sm:px-5">
                <Skeleton className="h-4 w-24" />
                {Array.from({ length: 6 }).map((__, row) => (
                  <div key={row} className="flex justify-between py-1">
                    <Skeleton className="h-3 w-14" />
                    <Skeleton className="h-3 w-36" />
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>

        {/* 历史指标骨架 */}
        <Card className="shadow-none">
          <CardHeader className="px-4 pb-0 sm:px-5">
            <Skeleton className="h-4 w-16" />
          </CardHeader>
          <CardContent className="px-4 sm:px-5">
            <div className="mb-4 flex flex-col gap-2 md:flex-row md:justify-between">
              <Skeleton className="h-9 w-full rounded-lg md:w-72" />
              <Skeleton className="h-9 w-full rounded-lg md:w-64" />
            </div>
            <Skeleton className="h-56 w-full rounded-lg sm:h-64" />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
