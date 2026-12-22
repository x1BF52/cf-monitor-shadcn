import * as React from 'react'

import { ServerCardSkeleton } from '@/components/server-card-skeleton'
import type { PingStyle } from '@/lib/preferences'
import type { NetNames } from '@/lib/three-net'
import type { Server } from '@/lib/types'

const LazyServerCard = React.lazy(() =>
  import('@/components/server-card').then((m) => ({ default: m.ServerCard }))
)

export function ServerCardGridLazy({
  servers,
  onlineMap,
  now,
  variant,
  showGroupTag = true,
  showPrice,
  showExpire,
  showValue,
  remainingById,
  showTraffic,
  showThreeNet,
  pingStyle,
  latencyWindow,
  netNames,
}: {
  servers: Server[]
  onlineMap: Map<string, boolean>
  now: number
  variant: 'grid' | 'ring'
  showGroupTag?: boolean
  showPrice: boolean
  showExpire: boolean
  showValue: boolean
  remainingById: Record<string, number>
  showTraffic: boolean
  showThreeNet: boolean
  pingStyle: PingStyle
  latencyWindow?: { points: number; hours: number }
  netNames: NetNames
}) {
  return (
    <React.Suspense
      fallback={
        <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {Array.from({ length: Math.min(Math.max(servers.length, 3), 6) }).map(
            (_, i) => (
              <ServerCardSkeleton key={i} variant={variant} />
            )
          )}
        </div>
      }
    >
      <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        {servers.map((server) => (
          <LazyServerCard
            key={server.id}
            server={server}
            online={onlineMap.get(server.id) ?? false}
            now={now}
            variant={variant}
            showGroupTag={showGroupTag}
            showPrice={showPrice}
            showExpire={showExpire}
            showValue={showValue}
            remainingValue={remainingById[server.id] ?? 0}
            showTraffic={showTraffic}
            showThreeNet={showThreeNet}
            pingStyle={pingStyle}
            latencyWindow={latencyWindow}
            netNames={netNames}
          />
        ))}
      </div>
    </React.Suspense>
  )
}
