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
import {
  ALL_FILTER_TAB,
  decodeFilterTab,
  encodeFilterTab,
  sortServers,
  useServerFilters,
  type SortField,
} from '@/hooks/use-server-filters'
import { useServers } from '@/hooks/use-servers'
import { remainingValueCNY, sumTotalValueCNY } from '@/lib/finance'
import {
  isOnline,
  normalizeRegionCode,
  normalizeServerGroup,
  parseServerTags,
  timeAgo,
} from '@/lib/format'

const SORT_FIELD_LABELS: Record<Exclude<SortField, 'default'>, string> = {
  name: '名称',
  status: '状态',
  cpu: 'CPU',
  ram: '内存',
  disk: '磁盘',
  netIn: '下行速率',
  netOut: '上行速率',
  traffic: '月流量',
  price: '价格',
  expire: '到期时间',
  uptime: '运行时长',
}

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
    frozenAt,
    lastSyncAt,
    retryLoad,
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
    clearInvalidFilters,
    setStatus,
    setQuery,
    toggleSort,
    clearSort,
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

  // 主动暂停或本地异常断连时冻结观察时钟（保留节点真实心跳），避免本地失联把全站判成离线
  const statusClock = frozenAt ?? now

  // 统一基于分层时钟计算在线状态，避免 React.memo 卡片状态滞后
  const onlineMap = React.useMemo(() => {
    const map = new Map<string, boolean>()
    for (const s of servers) {
      map.set(s.id, isOnline(s, statusClock))
    }
    return map
  }, [servers, statusClock])

  // 后台关闭价格/到期/流量列时，拦截对应 URL 排序参数，防止暴露隐藏字段顺序
  const effectiveSortBy: SortField = React.useMemo(() => {
    if (sortBy === 'price' && !visibility.showPrice) return 'default'
    if (sortBy === 'expire' && !visibility.showExpire) return 'default'
    if (sortBy === 'traffic' && !visibility.showTraffic) return 'default'
    return sortBy
  }, [sortBy, visibility.showPrice, visibility.showExpire, visibility.showTraffic])

  const sorted = React.useMemo(
    () => sortServers(servers, effectiveSortBy, sortDir, onlineMap, rates),
    [servers, effectiveSortBy, sortDir, onlineMap, rates]
  )

  const filtered = React.useMemo(() => {
    let list =
      group === null
        ? sorted
        : sorted.filter((s) => normalizeServerGroup(s.server_group) === group)
    if (region !== null) {
      list = list.filter((s) => normalizeRegionCode(s.region) === region)
    }
    if (status === 'online') {
      list = list.filter((s) => onlineMap.get(s.id) === true)
    } else if (status === 'offline') {
      list = list.filter((s) => onlineMap.get(s.id) !== true)
    }
    const q = deferredQuery.trim().toLowerCase()
    if (q) {
      list = list.filter((s) =>
        [
          s.name,
          normalizeServerGroup(s.server_group),
          s.os,
          normalizeRegionCode(s.region),
          ...parseServerTags(s.tags),
          s.cpu_info,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
    }
    return list
  }, [sorted, group, region, status, deferredQuery, onlineMap])

  // 单次遍历计算汇总指标（仅用存在有效 CPU 样本的在线节点计算平均 CPU，避免缺测拉低均值）
  const summary = React.useMemo(() => {
    let onlineCount = 0
    let cpuCount = 0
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
        if (typeof s.cpu === 'number' && Number.isFinite(s.cpu)) {
          cpuSum += s.cpu
          cpuCount += 1
        }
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
      avgCpu: cpuCount > 0 ? cpuSum / cpuCount : 0,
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

  // 聚合分组列表（始终按全站计数）：自定义分组排前面，默认 Default 放最后；仅存在 >=2 个分组时显示分组切换
  const groups = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of servers) {
      const g = normalizeServerGroup(s.server_group)
      counts.set(g, (counts.get(g) ?? 0) + 1)
    }
    return Array.from(counts.entries()).sort((a, b) => {
      const aDefault = a[0] === 'Default'
      const bDefault = b[0] === 'Default'
      if (aDefault !== bDefault) return aDefault ? 1 : -1
      return b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')
    })
  }, [servers])

  // 当前分组内的节点集合（地区作为下级筛选，计数跟随已选分组变化）
  const groupScopedServers = React.useMemo(() => {
    if (group === null) return servers
    return servers.filter((s) => normalizeServerGroup(s.server_group) === group)
  }, [servers, group])

  // 从当前分组聚合地区计数；首屏尚未有 servers 且未选分组时回退归一化 regionStats
  const regions = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of groupScopedServers) {
      const code = normalizeRegionCode(s.region)
      if (code) {
        counts.set(code, (counts.get(code) ?? 0) + 1)
      }
    }
    if (counts.size > 0 || servers.length > 0) {
      return Array.from(counts.entries()).sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
      )
    }
    for (const [rawCode, count] of Object.entries(regionStats)) {
      const code = normalizeRegionCode(rawCode)
      if (code) counts.set(code, (counts.get(code) ?? 0) + count)
    }
    return Array.from(counts.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    )
  }, [groupScopedServers, servers.length, regionStats])

  // 统一原子校验 URL 中的失效分组与地区条件，避免旧链接或切分组后卡在死空列表
  React.useEffect(() => {
    if (loading || servers.length === 0) return
    const invalidGroup =
      group !== null && !groups.some(([name]) => name === group)
    const invalidRegion =
      region !== null &&
      !invalidGroup &&
      !regions.some(([code]) => code === region)
    if (invalidGroup || invalidRegion) {
      clearInvalidFilters({
        clearGroup: invalidGroup,
        clearRegion: invalidRegion,
      })
    }
  }, [loading, servers.length, group, region, groups, regions, clearInvalidFilters])

  const siteTitle = config?.site_title || 'Not Nezha'
  const hasMultipleGroups = groups.length > 1
  const showGroupDropdown = groups.length > 4
  // 同时存在分组 Tab 与地区时，地区自动收敛为紧凑下拉菜单，保持单行极简工具栏
  const showRegionDropdown = regions.length > 5 || hasMultipleGroups
  // 仅在多分组且当前查看「全部」时显示卡片上的分组胶囊，选中具体分组后隐藏重复标记
  const showGroupTag = hasMultipleGroups && group === null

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

  const isEmptyList = servers.length === 0 && !loading && !error
  const headerSubtitle = (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={
          isEmptyList
            ? 'inline-block size-1.5 rounded-full bg-muted-foreground/50'
            : connection === 'connected'
              ? 'inline-block size-1.5 rounded-full bg-[var(--status-online-dot)]'
              : connection === 'disconnected'
                ? 'inline-block size-1.5 rounded-full bg-destructive'
                : 'inline-block size-1.5 rounded-full bg-warning'
        }
        aria-hidden="true"
      />
      <span aria-live="polite">
        {isEmptyList
          ? '暂无节点'
          : connection === 'connected'
            ? '实时连接'
            : connection === 'connecting'
              ? '连接中'
              : connection === 'paused'
                ? '快照已暂停'
                : '已断开 · 快照已冻结'}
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
        onReconnect={servers.length === 0 ? retryLoad : reconnect}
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
                          aria-label="按分组筛选节点"
                          className="h-9 gap-1.5 text-xs"
                        >
                          <Layers className="size-3.5 text-muted-foreground" />
                          <span className="max-w-24 truncate">
                            {group === null ? '全部分组' : group}
                          </span>
                          <ChevronDown className="size-3.5 text-muted-foreground" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="max-h-64 overflow-y-auto"
                      >
                        <DropdownMenuItem onClick={() => setGroup(null)}>
                          全部分组（{servers.length}）
                          {group === null && (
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
                      <Tabs
                        value={encodeFilterTab('g', group)}
                        onValueChange={(v) =>
                          setGroup(decodeFilterTab('g', v))
                        }
                      >
                        <TabsList
                          aria-label="按分组筛选节点"
                          className="h-auto flex-wrap"
                        >
                          <TabsTrigger
                            value={ALL_FILTER_TAB}
                            className="flex-none px-3"
                          >
                            全部
                          </TabsTrigger>
                          {groups.map(([name, count]) => (
                            <TabsTrigger
                              key={name}
                              value={encodeFilterTab('g', name)}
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
                          aria-label="按地区筛选节点"
                          className="h-9 gap-1.5 text-xs"
                        >
                          <Globe className="size-3.5 text-muted-foreground" />
                          <span>{region === null ? '全部地区' : region}</span>
                          <ChevronDown className="size-3.5 text-muted-foreground" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="max-h-64 overflow-y-auto"
                      >
                        <DropdownMenuItem onClick={() => setRegion(null)}>
                          全部地区（{groupScopedServers.length}）
                          {region === null && (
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
                      <Tabs
                        value={encodeFilterTab('r', region)}
                        onValueChange={(v) =>
                          setRegion(decodeFilterTab('r', v))
                        }
                      >
                        <TabsList
                          aria-label="按地区筛选节点"
                          className="h-auto flex-wrap"
                        >
                          <TabsTrigger
                            value={ALL_FILTER_TAB}
                            className="flex-none px-3"
                          >
                            全部
                          </TabsTrigger>
                          {regions.map(([code, count]) => (
                            <TabsTrigger
                              key={code}
                              value={encodeFilterTab('r', code)}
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
                className="absolute top-1/2 right-1 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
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

      {(hasActiveFilters || (view !== 'table' && effectiveSortBy !== 'default')) && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {hasActiveFilters
              ? `当前显示 ${filtered.length} / 共 ${servers.length} 台节点`
              : `当前排序：按${SORT_FIELD_LABELS[effectiveSortBy as Exclude<SortField, 'default'>]}${sortDir === 'asc' ? '升序' : '降序'}`}
          </span>
          <div className="flex items-center gap-3">
            {view !== 'table' && effectiveSortBy !== 'default' && (
              <button
                type="button"
                onClick={clearSort}
                className="text-primary underline-offset-4 hover:underline"
              >
                {hasActiveFilters
                  ? `按${SORT_FIELD_LABELS[effectiveSortBy]}${sortDir === 'asc' ? '升序' : '降序'} · 恢复默认`
                  : '恢复默认排序'}
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-primary underline-offset-4 hover:underline"
              >
                重置筛选
              </button>
            )}
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive sm:mt-6"
        >
          <span>加载失败：{error}</span>
          <Button variant="outline" size="sm" onClick={retryLoad}>
            重试
          </Button>
        </div>
      )}

      {view === 'table' ? (
        <div className="mt-4">
          <ServerTableLazy
            servers={filtered}
            onlineMap={onlineMap}
            now={statusClock}
            sortBy={effectiveSortBy}
            sortDir={sortDir}
            onSort={toggleSort}
            showGroupTag={showGroupTag}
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
              now={statusClock}
              showGroupTag={showGroupTag}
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
          now={statusClock}
          variant={view === 'ring' ? 'ring' : 'grid'}
          showGroupTag={showGroupTag}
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
