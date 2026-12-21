import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'

export function MetricBar({
  label,
  detail,
  percent,
  value,
  className,
}: {
  label: string
  detail?: string
  percent: number
  value: string
  className?: string
}) {
  const safePercent = Number.isFinite(percent)
    ? Math.min(100, Math.max(0, percent))
    : 0
  const tone =
    safePercent >= 90
      ? 'bg-destructive'
      : safePercent >= 75
        ? 'bg-warning'
        : 'bg-primary'

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate text-muted-foreground">
          <span>{label}</span>
          {detail ? (
            <span className="ml-1.5 text-[11px] text-muted-foreground/80 tabular-nums">
              {detail}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 font-medium tabular-nums">{value}</span>
      </div>
      <Progress
        value={safePercent}
        aria-label={`${label} ${value}`}
        indicatorClassName={tone}
        className="h-1.5"
      />
    </div>
  )
}
