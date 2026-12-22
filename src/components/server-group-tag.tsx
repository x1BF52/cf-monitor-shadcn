import { Badge } from '@/components/ui/badge'
import { formatGroupTag } from '@/lib/format'
import { cn } from '@/lib/utils'

export function ServerGroupTag({
  group,
  size = 'sm',
  className,
}: {
  group?: string | null
  size?: 'sm' | 'md'
  className?: string
}) {
  const label = formatGroupTag(group)
  if (!label) return null

  return (
    <Badge
      variant="outline"
      title={label}
      aria-label={`分组：${label}`}
      className={cn(
        'border-border/70 bg-muted/40 font-medium text-muted-foreground',
        size === 'sm'
          ? 'h-4 max-w-20 rounded px-1.5 py-0 text-[10px] leading-none'
          : 'max-w-36 rounded-md',
        className
      )}
    >
      <span className="truncate">{label}</span>
    </Badge>
  )
}
