import * as ProgressPrimitive from "@radix-ui/react-progress"
import * as React from "react"

import { cn } from "@/lib/utils"

function Progress({
  className,
  value,
  max = 100,
  indicatorClassName,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & {
  indicatorClassName?: string
}) {
  const safeMax =
    typeof max === "number" && Number.isFinite(max) && max > 0 ? max : 100
  const clamped =
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(safeMax, Math.max(0, value))
      : 0
  const pct = (clamped / safeMax) * 100

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={value === null ? null : clamped}
      max={safeMax}
      className={cn(
        "bg-primary/15 relative h-2 w-full overflow-hidden rounded-full",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          "bg-primary h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none",
          pct > 0 && "min-w-[1px]",
          indicatorClassName
        )}
        style={{ width: `${pct}%` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
