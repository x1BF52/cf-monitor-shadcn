import { Check, Layers, Monitor, Moon, Sun } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { SurfaceMode, ThemeMode } from '@/lib/preferences'

const MODE_OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'system', label: '跟随系统', icon: Monitor },
]

const SURFACE_OPTIONS: { value: SurfaceMode; label: string; hint: string }[] = [
  { value: 'solid', label: '实底', hint: '纯净无透图' },
  { value: 'soft', label: '柔和', hint: '轻透微模糊' },
  { value: 'glass', label: '毛玻璃', hint: '高透强模糊' },
]

export function ThemeToggle({
  mode,
  setMode,
  surface,
  setSurface,
}: {
  mode: ThemeMode
  setMode: (mode: ThemeMode) => void
  surface?: SurfaceMode
  setSurface?: (surface: SurfaceMode) => void
}) {
  const currentOption =
    MODE_OPTIONS.find((o) => o.value === mode) ?? MODE_OPTIONS[2]
  const Current = currentOption?.icon ?? Monitor

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={`切换外观（当前：${currentOption?.label ?? '跟随系统'}）`}
          title="切换外观"
        >
          <Current className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>外观主题</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {MODE_OPTIONS.map((option) => (
          <DropdownMenuItem
            key={option.value}
            onClick={() => setMode(option.value)}
          >
            <option.icon className="size-4" />
            {option.label}
            {mode === option.value && <Check className="ml-auto size-4" />}
          </DropdownMenuItem>
        ))}

        {surface && setSurface && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center gap-1.5">
              <Layers className="size-3.5 text-muted-foreground" />
              卡片材质
            </DropdownMenuLabel>
            {SURFACE_OPTIONS.map((option) => (
              <DropdownMenuItem
                key={option.value}
                onClick={() => setSurface(option.value)}
              >
                <span>{option.label}</span>
                <span className="ml-1 text-[11px] text-muted-foreground">
                  {option.hint}
                </span>
                {surface === option.value && (
                  <Check className="ml-auto size-4" />
                )}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
