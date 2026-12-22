import {
  Check,
  ChevronDown,
  Globe,
  Layers,
  Megaphone,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import * as React from 'react'

import { AccessGate } from '@/components/access-gate'
import { DashboardSkeleton } from '@/components/dashboard-skeleton'
import { Footer } from '@/components/footer'
import { ServerCardCompact } from '@/components/server-card-compact'
import { ServerCardGridLazy } from '@/components/server-card-lazy'
import { ServerTableLazy } from '@/components/server-table-lazy'
import { SiteHeader } from '@/components/site-header'
import { SummaryBar } from '@/components/summary-bar'
import { ViewSwitcher, type ViewMode } from '@/components/view-switcher'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApp } from '@/hooks/use-app'
import { useNow } from '@/hooks/use-now'
import { sortServers, useServerFilters } from '@/hooks/use-server-filters'
import { useServers } from '@/hooks/use-servers'
import { remainingValueCNY, sumTotalValueCNY } from '@/lib/finance'
import { isOnline, normalizeServerGroup, timeAgo } from '@/lib/format'

export function Dashboard() {
  const {
    config,
    configError,
    retryConfig,
    accessState,
    markAuthRequired,
    markVerificationRequired,
    setSysConfig,
    visibility,
    netNames,
    prefs,
    rates,
    setPref,
  } = useApp()
  const {
    servers,
    regionStats,
    loading,
    error,
    connection,
    lastSyncAt,
    reconnect,
  } = useServers({
    wsTimeoutMinutes: config?.frontend_ws_timeout_minutes ?? 0,
    enabled: accessState === 'ready',
    onSysConfig: setSysConfig,
    onAuthError: markAuthRequired,
    onForbiddenError: markVerificationRequired,
  })

  const now = useNow(15_000)
  const {
    group,
    region,
    status,
    query,
    deferredQuery,
    sortBy,
    sortDir,
    hasActiveFilters,
    setGroup,
    setRegion,
    setStatus,
    setQuery,
    toggleSort,
    resetFilters,
  } = useServerFilters()

  const [announcementClosed, setAnnouncementClosed] = React.useState(false)
  const searchInputRef = React.useRef<HTMLInputElement>(null)
  const view = prefs.view
  const changeView = (next: ViewMode) => setPref('view', next)

  // 快捷键：按 `/` 聚焦搜索框，按 `Escape` 清空搜索
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable ||
        !!target?.closest('[role="menu"], [role="dialog"]')
      if (e.key === '/' && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        searchInputRef.current?.focus()
      } else if (
        e.key === 'Escape' &&
        document.activeElement === searchInputRef.current &&
        query
      ) {
        setQuery('')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [query, setQuery])

  // 暂停连接时冻结快照基准时间，避免 5 分钟后将在线服务器误判为全站离线
  const statusClock =
    connection === 'paused' && lastSyncAt ? lastSyncAt : now

  // 统一基于分层时钟计算在线状态，避免 React.memo 卡片状态滞后
  const onlineMap = React.useMemo(() => {
    const map = new Map<string, boolean>()
    for (const s of servers) {
      map.set(s.id, isOnline(s, statusClock))
    }
    return map
  }, [servers, statusClock])

  const sorted = React.useMemo(
    () => sortServers(servers, sortBy, sortDir, onlineMap, rates),
    [servers, sortBy, sortDir, onlineMap, rates]
  )

  const filtered = React.useMemo(() => {
    let list =
      group === 'all'
        ? sorted
        : sorted.filter((s) => normalizeServerGroup(s.server_group) === group)
    if (region !== 'all') {
      list = list.filter((s) => s.region === region)
    }
    if (status === 'online') {
      list = list.filter((s) => onlineMap.get(s.id) === true)
    } else if (status === 'offline') {
      list = list.filter((s) => onlineMap.get(s.id) !== true)
    }
    const q = deferredQuery.trim().toLowerCase()
    if (q) {
      list = list.filter((s) =>
        [s.name, s.server_group, s.os, s.region, s.tags, s.cpu_info]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
    }
    return list
  }, [sorted, group, region, status, deferredQuery, onlineMap])

  // 单次遍历计算汇总指标
  const summary = React.useMemo(() => {
    let onlineCount = 0
    let cpuSum = 0
    let speedIn = 0
    let speedOut = 0
    let netRx = 0
    let netTx = 0
    for (const s of servers) {
      netRx += s.net_rx ?? 0
      netTx += s.net_tx ?? 0
      if (onlineMap.get(s.id)) {
        onlineCount += 1
        cpuSum += s.cpu ?? 0
        speedIn += s.net_in_speed ?? 0
        speedOut += s.net_out_speed ?? 0
      }
    }
    return {
      total: servers.length,
      online: onlineCount,
      speedIn,
      speedOut,
      netRx,
      netTx,
      avgCpu: onlineCount > 0 ? cpuSum / onlineCount : 0,
    }
  }, [servers, onlineMap])

  // 财务每小时更新一次时间基准；直接线性计算，零 JSON 序列化/反序列化与 ref render 读写
  const billingHourBucket = Math.floor(now / 3_600_000)
  const { totalValue, remainingTotal, remainingById } = React.useMemo(() => {
    if (!visibility.showValue || servers.length === 0) {
      return {
        totalValue: 0,
        remainingTotal: 0,
        remainingById: {} as Record<string, number>,
      }
    }
    const calcNow = billingHourBucket * 3_600_000
    const byId: Record<string, number> = {}
    let total = 0
    for (const s of servers) {
      const value = remainingValueCNY(s, rates, calcNow)
      byId[s.id] = value
      total += value
    }
    return {
      totalValue: sumTotalValueCNY(servers, rates),
      remainingTotal: total,
      remainingById: byId,
    }
  }, [servers, rates, visibility.showValue, billingHourBucket])

  // 聚合分组列表：自定义分组排前面，默认 Default 放最后；仅存在 >=2 个分组时显示分组切换
  const groups = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of servers) {
      const g = normalizeServerGroup(s.server_group)
      counts.set(g, (counts.get(g) ?? 0) + 1)
    }
    return Array.from(counts.entries()).sort((a, b) => {
      const aDefault = a[0].toLowerCase() === 'default'
      const bDefault = b[0].toLowerCase() === 'default'
      if (aDefault !== bDefault) return aDefault ? 1 : -1
      return b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')
    })
  }, [servers])

  React.useEffect(() => {
    if (
      !loading &&
      group !== 'all' &&
      groups.length > 0 &&
      !groups.some(([name]) => name === group)
    ) {
      setGroup('all')
    }
  }, [loading, group, groups, setGroup])

  // 优先从实时 servers 列表聚合地区计数，确保与真实节点数一致；空列表时回退 regionStats
  const regions = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of servers) {
      if (s.region) {
        counts.set(s.region, (counts.get(s.region) ?? 0) + 1)
      }
    }
    if (counts.size > 0) {
      return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])
    }
    return Object.entries(regionStats).sort((a, b) => b[1] - a[1])
  }, [servers, regionStats])

  const siteTitle = config?.site_title || 'Not Nezha'
  const hasMultipleGroups = groups.length > 1
  const showGroupDropdown = groups.length > 4
  // 同时存在分组 Tab 与地区时，地区自动收敛为紧凑下拉菜单，保持单行极简工具栏
  const showRegionDropdown = regions.length > 5 || hasMultipleGroups

  // 私有站未登录或需人机验证时，呈现极简门禁而不请求受限数据
  if (
    accessState === 'login-required' ||
    accessState === 'verification-required'
  ) {
    return (
      <div className="mx-auto w-full max-w-6xl px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8">
        <SiteHeader
          leading={
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground sm:size-9">
              <Globe className="size-4" />
            </div>
          }
          title={siteTitle}
        />
        <AccessGate mode={accessState} onRetry={retryConfig} />
        <Footer
          version={config?.version}
          text={
            typeof config?.theme_options?.footer === 'string'
              ? config.theme_options.footer
              : ''
          }
        />
      </div>
    )
  }

  // 仅在节点列表首次加载中且无错误时展示整页骨架屏（配置失败不再阻塞首页）
  if ((accessState === 'checking' || loading) && !error) {
    return <DashboardSkeleton view={view} />
  }

  const headerSubtitle = (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={
          connection === 'connected'
            ? 'inline-block size-1.5 rounded-full bg-[var(--status-online-dot)]'
            : connection === 'disconnected'
              ? 'inline-block size-1.5 rounded-full bg-destructive'
              : 'inline-block size-1.5 rounded-full bg-warning'
        }
        aria-hidden="true"
      />
      <span aria-live="polite">
        {connection === 'connected'
          ? '实时连接'
          : connection === 'connecting'
            ? '连接中'
            : connection === 'paused'
              ? '快照已暂停'
              : '已断开'}
      </span>
      {lastSyncAt ? <span>· {timeAgo(lastSyncAt, now)}</span> : null}
    </span>
  )

  return (
    <div className="mx-auto w-full max-w-6xl px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8">
      <SiteHeader
        leading={
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground sm:size-9">
            <svg
              viewBox="0 0 24 24"
              className="size-4 sm:size-4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="3" width="20" height="7" rx="2" />
              <rect x="2" y="14" width="20" height="7" rx="2" />
              <circle cx="6.5" cy="6.5" r="1" fill="currentColor" />
              <circle cx="6.5" cy="17.5" r="1" fill="currentColor" />
            </svg>
          </div>
        }
        title={siteTitle}
        subtitle={headerSubtitle}
      />

      {configError && (
        <div
          role="alert"
          className="surface-card mb-3 flex items-center justify-between gap-2 rounded-xl border border-warning/40 px-3.5 py-2 text-xs text-muted-foreground"
        >
          <span>站点配置加载失败（已使用默认配置）：{configError}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={retryConfig}
            className="h-7 shrink-0 px-2 text-xs"
          >
            <RefreshCw className="size-3" />
            重试
          </Button>
        </div>
      )}

      {/* 哪吒风 4 格可点击概览卡（直接兼任全部/在线/离线筛选） */}
      <SummaryBar
        total={summary.total}
        online={summary.online}
        speedIn={summary.speedIn}
        speedOut={summary.speedOut}
        netRx={summary.netRx}
        netTx={summary.netTx}
        avgCpu={summary.avgCpu}
        totalValueCNY={totalValue}
        remainingValueCNY={remainingTotal}
        showValue={visibility.showValue}
        status={status}
        onStatusChange={setStatus}
        connection={connection}
        onReconnect={reconnect}
        loading={loading}
      />

      {typeof config?.theme_options?.announcement === 'string' &&
        config.theme_options.announcement.trim() &&
        !announcementClosed && (
          <div className="surface-card mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm sm:mt-4 sm:px-4 sm:py-3">
            <Megaphone className="mt-0.5 size-4 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 break-words whitespace-pre-wrap">
              {config.theme_options.announcement}
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 shrink-0"
              onClick={() => setAnnouncementClosed(true)}
              aria-label="关闭公告"
            >
              <X className="size-4" />
            </Button>
          </div>
        )}

      {/* 单行极简工具栏：分组 / 地区筛选 + 搜索 + 视图切换 */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {loading && regions.length === 0 ? (
            <div className="flex gap-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-16 rounded-lg" />
              ))}
            </div>
          ) : (
            <>
              {hasMultipleGroups && (
                <>
                  <div
                    className={
                      showGroupDropdown ? 'block' : 'block sm:hidden'
                    }
                  >
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 gap-1.5 text-xs"
                        >
                          <Layers className="size-3.5 text-muted-foreground" />
                          <span className="max-w-24 truncate">
                            {group === 'all' ? '全部分组' : group}
                          </span>
                          <ChevronDown className="size-3.5 text-muted-foreground" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="max-h-64 overflow-y-auto"
                      >
                        <DropdownMenuItem onClick={() => setGroup('all')}>
                          全部分组（{servers.length}）
                          {group === 'all' && (
                            <Check className="ml-auto size-4" />
                          )}
                        </DropdownMenuItem>
                        {groups.map(([name, count]) => (
                          <DropdownMenuItem
                            key={name}
                            onClick={() => setGroup(name)}
                          >
                            <span className="truncate">{name}</span>
                            <span className="ml-1 text-muted-foreground">
                              · {count}
                            </span>
                            {group === name && (
                              <Check className="ml-auto size-4" />
                            )}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {!showGroupDropdown && (
                    <div className="hidden sm:block">
                      <Tabs value={group} onValueChange={setGroup}>
                        <TabsList className="h-auto flex-wrap">
                          <TabsTrigger value="all" className="flex-none px-3">
                            全部
                          </TabsTrigger>
                          {groups.map(([name, count]) => (
                            <TabsTrigger
                              key={name}
                              value={name}
                              className="flex-none px-3"
                            >
                              {name} · {count}
                            </TabsTrigger>
                          ))}
                        </TabsList>
                      </Tabs>
                    </div>
                  )}
                </>
              )}

              {regions.length > 1 && (
                <>
                  <div
                    className={
                      showRegionDropdown ? 'block' : 'block sm:hidden'
                    }
                  >
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 gap-1.5 text-xs"
                        >
                          <Globe className="size-3.5 text-muted-foreground" />
                          <span>{region === 'all' ? '全部地区' : region}</span>
                          <ChevronDown className="size-3.5 text-muted-foreground" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="max-h-64 overflow-y-auto"
                      >
                        <DropdownMenuItem onClick={() => setRegion('all')}>
                          全部地区（{servers.length}）
                          {region === 'all' && (
                            <Check className="ml-auto size-4" />
                          )}
                        </DropdownMenuItem>
                        {regions.map(([code, count]) => (
                          <DropdownMenuItem
                            key={code}
                            onClick={() => setRegion(code)}
                          >
                            {code} · {count}
                            {region === code && (
                              <Check className="ml-auto size-4" />
                            )}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {!showRegionDropdown && (
                    <div className="hidden sm:block">
                      <Tabs value={region} onValueChange={setRegion}>
                        <TabsList className="h-auto flex-wrap">
                          <TabsTrigger value="all" className="flex-none px-3">
                            全部
                          </TabsTrigger>
                          {regions.map(([code, count]) => (
                            <TabsTrigger
                              key={code}
                              value={code}
                              className="flex-none px-3"
                            >
                              {code} · {count}
                            </TabsTrigger>
                          ))}
                        </TabsList>
                      </Tabs>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
          <div className="relative flex-1 sm:flex-none">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索节点…"
              aria-label="搜索节点"
              className="w-full pr-7 pl-8 sm:w-48"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-flex"
              >
                /
              </kbd>
            )}
          </div>
          <ViewSwitcher value={view} onChange={changeView} />
        </div>
      </div>

      {hasActiveFilters && (
        <div className="mt-2.5 flex items-center justify-between text-xs text-muted-foreground">
          <span className="tabular-nums">
            当前显示 {filtered.length} / 共 {servers.length} 台节点
          </span>
          <button
            type="button"
            onClick={resetFilters}
            className="text-primary underline-offset-4 hover:underline"
          >
            重置筛选
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive sm:mt-6"
        >
          <span>加载失败：{error}</span>
          <Button variant="outline" size="sm" onClick={reconnect}>
            重试
          </Button>
        </div>
      )}

      {view === 'table' ? (
        <div className="mt-4">
          <ServerTableLazy
            servers={filtered}
            onlineMap={onlineMap}
            now={now}
            sortBy={sortBy}
            sortDir={sortDir}
            onSort={toggleSort}
            showPrice={visibility.showPrice}
            showExpire={visibility.showExpire}
            showTraffic={visibility.showTraffic}
          />
        </div>
      ) : view === 'compact' ? (
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:gap-3 xl:grid-cols-2">
          {filtered.map((server) => (
            <ServerCardCompact
              key={server.id}
              server={server}
              online={onlineMap.get(server.id) ?? false}
              now={now}
              showPrice={visibility.showPrice}
              showExpire={visibility.showExpire}
              showValue={visibility.showValue}
              remainingValue={remainingById[server.id] ?? 0}
              showTraffic={visibility.showTraffic}
              showThreeNet={visibility.showThreeNet}
              netNames={netNames}
            />
          ))}
        </div>
      ) : (
        <ServerCardGridLazy
          servers={filtered}
          onlineMap={onlineMap}
          now={now}
          variant={view === 'ring' ? 'ring' : 'grid'}
          showPrice={visibility.showPrice}
          showExpire={visibility.showExpire}
          showValue={visibility.showValue}
          remainingById={remainingById}
          showTraffic={visibility.showTraffic}
          showThreeNet={visibility.showThreeNet}
          pingStyle={prefs.pingStyle}
          latencyWindow={config?.latency_window}
          netNames={netNames}
        />
      )}

      {!loading && filtered.length === 0 && !error && (
        <div className="surface-card mt-4 rounded-xl border py-14 text-center text-sm text-muted-foreground">
          {hasActiveFilters ? '没有符合筛选条件的节点' : '没有可显示的节点'}
        </div>
      )}

      <Footer
        version={config?.version}
        loading={false}
        text={
          typeof config?.theme_options?.footer === 'string'
            ? config.theme_options.footer
            : ''
        }
      />
    </div>
  )
}
