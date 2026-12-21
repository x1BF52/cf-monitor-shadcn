import { formatPercentSmart, getUsageTone } from '@/lib/format'

export function RingGauge({
  value,
  label,
  sublabel,
  tooltip,
  minDecimals,
  unlimited = false,
}: {
  value: number
  label: string
  sublabel?: string
  tooltip?: string
  minDecimals?: number
  unlimited?: boolean
}) {
  const rawPct = Number.isFinite(value) ? Math.max(0, value) : 0
  const fillPct = Math.min(100, rawPct)
  const r = 26
  const c = 2 * Math.PI * r
  const tone = getUsageTone(rawPct)
  const stroke =
    tone === 'destructive'
      ? 'var(--color-destructive)'
      : tone === 'warning'
        ? 'var(--color-warning)'
        : 'var(--status-online-dot)'

  const displayText = unlimited
    ? '∞'
    : formatPercentSmart(rawPct, { minDecimals })
  const ariaLabel = unlimited
    ? `${label} 无限`
    : `${label} ${displayText}${tooltip ? ` (${tooltip})` : ''}`

  return (
    <div className="flex min-w-0 flex-col items-center gap-1" title={tooltip}>
      <div className="relative size-13 sm:size-14 xl:size-15">
        <svg
          viewBox="0 0 64 64"
          className="size-full -rotate-90"
          role="img"
          aria-label={ariaLabel}
        >
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke="var(--color-muted)"
            strokeWidth="6"
          />
          {!unlimited && fillPct > 0 && (
            <circle
              cx="32"
              cy="32"
              r={r}
              fill="none"
              stroke={stroke}
              strokeWidth="6"
              strokeLinecap={fillPct >= 2 ? 'round' : 'butt'}
              strokeDasharray={c}
              strokeDashoffset={c * (1 - fillPct / 100)}
              className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums sm:text-xs">
          {displayText}
        </div>
      </div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      {sublabel && (
        <div className="max-w-full truncate text-[10px] text-muted-foreground/85 tabular-nums">
          {sublabel}
        </div>
      )}
    </div>
  )
}
