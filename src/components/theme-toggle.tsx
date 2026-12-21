import { Activity, Check, Layers, Monitor, Moon, Sun } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { PingStyle, SurfaceMode, ThemeMode } from '@/lib/preferences'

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

const PING_STYLE_OPTIONS: { value: PingStyle; label: string; hint: string }[] = [
  { value: 'strip', label: '胶囊状态条', hint: '延迟+丢包' },
  { value: 'sparkline', label: '迷你折线图', hint: '经典走势' },
]

export function ThemeToggle({
  mode,
  setMode,
  surface,
  setSurface,
  pingStyle,
  setPingStyle,
}: {
  mode: ThemeMode
  setMode: (mode: ThemeMode) => void
  surface?: SurfaceMode
  setSurface?: (surface: SurfaceMode) => void
  pingStyle?: PingStyle
  setPingStyle?: (style: PingStyle) => void
}) {
  const currentOption =
    MODE_OPTIONS.find((o) => o.value === mode) ?? MODE_OPTIONS[2]
  const Current = currentOption?.icon ?? Monitor

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 sm:size-9"
          aria-label={`切换外观（当前：${currentOption?.label ?? '跟随系统'}）`}
          title="切换外观"
        >
          <Current className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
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

        {pingStyle && setPingStyle && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center gap-1.5">
              <Activity className="size-3.5 text-muted-foreground" />
              三网样式
            </DropdownMenuLabel>
            {PING_STYLE_OPTIONS.map((option) => (
              <DropdownMenuItem
                key={option.value}
                onClick={() => setPingStyle(option.value)}
              >
                <span>{option.label}</span>
                <span className="ml-1 text-[11px] text-muted-foreground">
                  {option.hint}
                </span>
                {pingStyle === option.value && (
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
