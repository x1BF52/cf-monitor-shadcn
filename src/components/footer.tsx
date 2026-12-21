import { Skeleton } from '@/components/ui/skeleton'

export function Footer({
  version,
  text,
  loading = false,
}: {
  version?: string
  text?: string
  loading?: boolean
}) {
  if (loading) {
    return (
      <footer className="mt-10 flex items-center justify-between border-t border-border/60 py-5">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-3 w-36" />
      </footer>
    )
  }

  return (
    <footer className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-border/60 py-5 text-xs text-muted-foreground sm:flex-row">
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
        {text && <span className="text-foreground/80">{text}</span>}
        <a
          href="https://github.com/x1BF52/cf-monitor-shadcn"
          target="_blank"
          rel="noreferrer"
          className="underline-offset-4 hover:text-foreground hover:underline"
        >
          cf-monitor-shadcn
        </a>
      </div>
      <div className="text-[11px]">
        Powered by{' '}
        <a
          href="https://github.com/huilang-me/CF-Server-Monitor/"
          target="_blank"
          rel="noreferrer"
          title={version ? `v${version}` : undefined}
          className="underline-offset-4 hover:text-foreground hover:underline"
        >
          CF Server Monitor
        </a>
      </div>
    </footer>
  )
}
