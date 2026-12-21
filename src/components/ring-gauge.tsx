import { formatPercentSmart } from '@/lib/format'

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
  const pct = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  const r = 26
  const c = 2 * Math.PI * r
  const stroke =
    pct >= 90
      ? 'var(--color-destructive)'
      : pct >= 75
        ? 'var(--color-warning)'
        : 'var(--color-primary)'

  const displayText = unlimited
    ? '∞'
    : formatPercentSmart(pct, { minDecimals })
  const ariaLabel = unlimited
    ? `${label} 无限`
    : `${label} ${displayText}${tooltip ? ` (${tooltip})` : ''}`

  return (
    <div className="flex flex-col items-center gap-1" title={tooltip}>
      <div className="relative">
        <svg
          width="64"
          height="64"
          viewBox="0 0 64 64"
          className="-rotate-90"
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
          {!unlimited && pct > 0 && (
            <circle
              cx="32"
              cy="32"
              r={r}
              fill="none"
              stroke={stroke}
              strokeWidth="6"
              strokeLinecap={pct >= 2 ? 'round' : 'butt'}
              strokeDasharray={c}
              strokeDashoffset={c * (1 - pct / 100)}
              className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-xs font-semibold tabular-nums">
          {displayText}
        </div>
      </div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      {sublabel && (
        <div className="max-w-16 truncate text-[10px] text-muted-foreground/85 tabular-nums">
          {sublabel}
        </div>
      )}
    </div>
  )
}
