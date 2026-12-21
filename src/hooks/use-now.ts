import * as React from 'react'

// 分层时钟：默认每 15 秒更新一次，切后台自动暂停，切回前台立即校准。
// 用于驱动在线状态、相对更新时间等时间敏感派生值，避免每秒触发整页重渲染。
export function useNow(intervalMs = 15_000): number {
  const [now, setNow] = React.useState(() => Date.now())

  React.useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null

    const start = () => {
      if (timer || document.hidden) return
      timer = setInterval(() => {
        setNow(Date.now())
      }, intervalMs)
    }

    const stop = () => {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        stop()
      } else {
        setNow(Date.now())
        start()
      }
    }

    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [intervalMs])

  return now
}
