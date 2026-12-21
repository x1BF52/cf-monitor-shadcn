import { Lock, RefreshCw, ShieldAlert } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { adminUrl } from '@/lib/api'

export function AccessGate({
  mode,
  onRetry,
}: {
  mode: 'login-required' | 'verification-required'
  onRetry: () => void
}) {
  const isLogin = mode === 'login-required'
  const loginHref = adminUrl()

  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-md items-center justify-center px-4 py-12">
      <Card className="w-full py-6 shadow-none">
        <CardContent className="flex flex-col items-center gap-4 px-6 text-center">
          <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            {isLogin ? (
              <Lock className="size-4" />
            ) : (
              <ShieldAlert className="size-4" />
            )}
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              {isLogin ? '站点已启用私有访问' : '需要完成人机验证'}
            </h2>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {isLogin
                ? '请前往管理后台登录后返回查看监控数据。'
                : '当前站点启用了 Cloudflare Turnstile 验证，请前往后台或刷新完成验证后再访问。'}
            </p>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Button size="sm" asChild>
              <a href={loginHref}>{isLogin ? '前往登录' : '前往验证'}</a>
            </Button>
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RefreshCw className="size-3.5" />
              重新检查
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
