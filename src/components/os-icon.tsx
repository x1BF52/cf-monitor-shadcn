import * as React from 'react'

import { osIconUrl } from '@/lib/os-icon'

export function OsIcon({
  os,
  className,
}: {
  os?: string
  className?: string
}) {
  const src = osIconUrl(os)
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null)
  if (failedSrc === src) return null
  return (
    <img
      src={src}
      alt=""
      className={className ?? 'size-3.5 shrink-0'}
      loading="lazy"
      onError={() => setFailedSrc(src)}
    />
  )
}
