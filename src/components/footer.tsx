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
      <footer className="surface-card mt-8 rounded-xl border px-4 py-4">
        <div className="flex flex-col items-center gap-2">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-3 w-28" />
        </div>
      </footer>
    )
  }

  return (
    <footer className="surface-card mt-8 rounded-xl border px-4 py-4 text-center text-xs text-muted-foreground">
      {text && <p className="mb-1 text-foreground/85">{text}</p>}
      <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px]">
        <a
          href="https://github.com/x1BF52/cf-monitor-shadcn"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-foreground/90 underline-offset-4 hover:underline"
        >
          cf-monitor-shadcn
        </a>
        <span aria-hidden="true">·</span>
        <span>
          Powered by{' '}
          <a
            href="https://github.com/huilang-me/CF-Server-Monitor/"
            target="_blank"
            rel="noreferrer"
            className="underline-offset-4 hover:underline"
          >
            CF-Server-Monitor
          </a>
          {version ? ` v${version}` : ''}
        </span>
      </p>
    </footer>
  )
}
