import { Badge } from '@/components/ui/badge'

export function ServerGroupTag({ group }: { group?: string | null }) {
  const label = group?.trim()
  if (!label) return null

  return (
    <Badge
      variant="outline"
      title={label}
      aria-label={`分组：${label}`}
      className="h-4 max-w-24 rounded-full border-border/70 bg-muted/35 px-1.5 py-0 text-[9px] font-medium leading-none text-muted-foreground"
    >
      <span className="truncate">{label}</span>
    </Badge>
  )
}
