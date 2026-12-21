import { lazy, Suspense, useEffect, useRef } from 'react'
import {
  HashRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from 'react-router-dom'

import { DetailSkeleton } from '@/components/detail-skeleton'
import { ErrorBoundary } from '@/components/error-boundary'
import { AppProvider } from '@/hooks/use-app'
import { Dashboard } from '@/pages/dashboard'

const ServerDetail = lazy(() =>
  import('@/pages/server-detail').then((m) => ({ default: m.ServerDetail }))
)

function ScrollManager() {
  const { pathname } = useLocation()
  const navType = useNavigationType()
  const positions = useRef<Record<string, number>>({})

  // 记录每个路由的滚动位置（不在 cleanup 中读取，避免路由切换后拿到被新页高度 clamp 的值）
  useEffect(() => {
    const onScroll = () => {
      positions.current[pathname] = window.scrollY
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
    }
  }, [pathname])

  useEffect(() => {
    if (navType === 'POP') {
      // 返回：恢复位置（列表数据异步渲染，重试几次直到高度足够；用户主动滚动时立即让出控制权）
      const target = positions.current[pathname] ?? 0
      if (target <= 0) return
      let attempts = 0
      let cancelled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const stop = () => {
        cancelled = true
        if (timer) clearTimeout(timer)
      }
      const restore = () => {
        if (cancelled) return
        window.scrollTo(0, target)
        attempts += 1
        if (attempts < 10 && Math.abs(window.scrollY - target) > 4) {
          timer = setTimeout(restore, 60)
        }
      }
      window.addEventListener('wheel', stop, { passive: true, once: true })
      window.addEventListener('touchstart', stop, { passive: true, once: true })
      restore()
      return () => {
        stop()
        window.removeEventListener('wheel', stop)
        window.removeEventListener('touchstart', stop)
      }
    }
    // 前进：新页面从顶部开始
    window.scrollTo(0, 0)
  }, [pathname, navType])

  return null
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <HashRouter>
          <ScrollManager />
          <div className="min-h-svh">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route
                path="/server/:id"
                element={
                  <Suspense fallback={<DetailSkeleton />}>
                    <ServerDetail />
                  </Suspense>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </HashRouter>
      </AppProvider>
    </ErrorBoundary>
  )
}
