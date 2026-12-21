import { Heart, MoreHorizontal, Settings } from 'lucide-react'
import * as React from 'react'

import { ThemeToggle } from '@/components/theme-toggle'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useApp } from '@/hooks/use-app'
import { adminUrl } from '@/lib/api'

const DEFAULT_GITHUB = 'https://github.com/x1BF52/cf-monitor-shadcn'

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.07.78 2.16 0 1.56-.01 2.82-.01 3.2 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5z" />
    </svg>
  )
}

function readSafeHttpUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.href
      : ''
  } catch {
    return ''
  }
}

export function SiteHeader({
  leading,
  title,
  badge,
  subtitle,
}: {
  leading: React.ReactNode
  title: React.ReactNode
  badge?: React.ReactNode
  subtitle?: React.ReactNode
}) {
  const { config, prefs, setPref } = useApp()
  const options = config?.theme_options || {}
  const github = readSafeHttpUrl(options.github) || DEFAULT_GITHUB
  const afdian = readSafeHttpUrl(options.afdian)
  const adminHref = adminUrl()

  return (
    <header className="surface-card mb-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 shadow-xs sm:mb-6 sm:px-4 sm:py-3">
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        {leading}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-base font-semibold leading-tight sm:text-lg">
              {title}
            </h1>
            {badge}
          </div>
          {subtitle ? (
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {subtitle}
            </div>
          ) : null}
        </div>
      </div>

      {/* 桌面端直接展开快捷按钮 */}
      <div className="hidden shrink-0 items-center gap-2 sm:flex">
        {github && (
          <Button variant="outline" size="icon" asChild>
            <a
              href={github}
              target="_blank"
              rel="noreferrer"
              aria-label="GitHub"
              title="GitHub"
            >
              <GitHubIcon className="size-4" />
            </a>
          </Button>
        )}
        {afdian && (
          <Button variant="outline" size="icon" asChild>
            <a
              href={afdian}
              target="_blank"
              rel="noreferrer"
              aria-label="爱发电"
              title="爱发电"
            >
              <Heart className="size-4" />
            </a>
          </Button>
        )}
        <Button variant="outline" size="icon" asChild>
          <a href={adminHref} aria-label="管理后台" title="管理后台">
            <Settings className="size-4" />
          </a>
        </Button>
        <ThemeToggle
          mode={prefs.mode}
          setMode={(m) => setPref('mode', m)}
          surface={prefs.surface}
          setSurface={(s) => setPref('surface', s)}
          pingStyle={prefs.pingStyle}
          setPingStyle={(p) => setPref('pingStyle', p)}
        />
      </div>

      {/* 移动端折叠次要入口，保证单行紧凑页头 */}
      <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
        <ThemeToggle
          mode={prefs.mode}
          setMode={(m) => setPref('mode', m)}
          surface={prefs.surface}
          setSurface={(s) => setPref('surface', s)}
          pingStyle={prefs.pingStyle}
          setPingStyle={(p) => setPref('pingStyle', p)}
        />
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="更多操作">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem asChild>
              <a href={adminHref}>
                <Settings className="size-4" />
                管理后台
              </a>
            </DropdownMenuItem>
            {github && (
              <DropdownMenuItem asChild>
                <a href={github} target="_blank" rel="noreferrer">
                  <GitHubIcon className="size-4" />
                  GitHub
                </a>
              </DropdownMenuItem>
            )}
            {afdian && (
              <DropdownMenuItem asChild>
                <a href={afdian} target="_blank" rel="noreferrer">
                  <Heart className="size-4" />
                  爱发电
                </a>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
