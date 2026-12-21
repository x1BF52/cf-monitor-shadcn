import * as React from 'react'

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

// Magic UI NumberTicker 的零依赖等价实现（requestAnimationFrame 缓动）
export function NumberTicker({
  value,
  decimals = 0,
  className,
}: {
  value: number
  decimals?: number
  className?: string
}) {
  const safeValue = Number.isFinite(value) ? value : 0
  const [text, setText] = React.useState(() => safeValue.toFixed(decimals))
  const fromRef = React.useRef(safeValue)
  const lastTextRef = React.useRef(text)
  const rafRef = React.useRef(0)

  React.useEffect(() => {
    const from = fromRef.current
    const to = safeValue
    const targetText = to.toFixed(decimals)

    if (from === to || lastTextRef.current === targetText || prefersReducedMotion()) {
      fromRef.current = to
      if (lastTextRef.current !== targetText) {
        lastTextRef.current = targetText
        setText(targetText)
      }
      return
    }

    const start = performance.now()
    const duration = 350
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = from + (to - from) * eased
      const nextText = next.toFixed(decimals)
      if (nextText !== lastTextRef.current) {
        lastTextRef.current = nextText
        setText(nextText)
      }
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        fromRef.current = to
      }
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(rafRef.current)
      fromRef.current = to
    }
  }, [safeValue, decimals])

  return <span className={className}>{text}</span>
}
