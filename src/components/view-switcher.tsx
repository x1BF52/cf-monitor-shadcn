import { CircleDashed, LayoutGrid, Rows3, Table2 } from 'lucide-react'

import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ViewMode } from '@/lib/preferences'

export type { ViewMode }

const VIEWS: { value: ViewMode; label: string; icon: typeof LayoutGrid }[] = [
  { value: 'compact', label: '极简横条', icon: Rows3 },
  { value: 'grid', label: '详细卡片', icon: LayoutGrid },
  { value: 'ring', label: '环形视图', icon: CircleDashed },
  { value: 'table', label: '表格视图', icon: Table2 },
]

export function ViewSwitcher({
  value,
  onChange,
}: {
  value: ViewMode
  onChange: (value: ViewMode) => void
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as ViewMode)}>
      <TabsList>
        {VIEWS.map((v) => (
          <TabsTrigger
            key={v.value}
            value={v.value}
            title={v.label}
            aria-label={v.label}
            className="flex-none px-2"
          >
            <v.icon className="size-4" />
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}
