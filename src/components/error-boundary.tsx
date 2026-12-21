import * as React from 'react'

import { Button } from '@/components/ui/button'

interface State {
  error: Error | null
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Uncaught UI error:', error, info.componentStack)
  }

  private handleReload = () => {
    window.location.reload()
  }

  private handleHome = () => {
    this.setState({ error: null })
    window.location.hash = '#/'
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto flex min-h-svh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold">页面渲染出错</h1>
            <p className="text-sm text-muted-foreground">
              {this.state.error.message || '发生了未知错误，请尝试刷新页面。'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={this.handleHome}>
              返回首页
            </Button>
            <Button onClick={this.handleReload}>刷新页面</Button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
