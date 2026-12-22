import * as React from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'

import { ServerGroupTag } from '@/components/server-group-tag'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { SortDir, SortField } from '@/hooks/use-server-filters'
import {
  formatBytes,
  formatExpiry,
  formatMB,
  formatPrice,
  formatSpeed,
  formatTrafficPercent,
  formatUptime,
  trafficLimitBytes,
  trafficPercentRaw,
  trafficUsedBytes,
  usedPercent,
} from '@/lib/format'
import type { Server } from '@/lib/types'
import { cn } from '@/lib/utils'

type SortableColumn = Exclude<SortField, 'default'>

function SortableHead({
  label,
  field,
  sortBy,
  sortDir,
  onSort,
  align = 'right',
}: {
  label: string
  field: SortableColumn
  sortBy: SortField
  sortDir: SortDir
  onSort: (field: SortableColumn) => void
  align?: 'left' | 'right'
}) {
  const active = sortBy === field
  const ariaSort = active
    ? sortDir === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none'

  return (
    <TableHead
      aria-sort={ariaSort}
      className={cn(
        'whitespace-nowrap bg-[var(--surface-elevated)] font-medium',
        align === 'right' && 'text-right'
      )}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className={cn(
          'inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground',
          active && 'text-foreground',
          align === 'right' && 'ml-auto flex-row-reverse'
        )}
      >
        <span>{label}</span>
        {active ? (
          sortDir === 'asc' ? (
            <ArrowUp className="size-3.5 text-primary" />
          ) : (
            <ArrowDown className="size-3.5 text-primary" />
          )
        ) : (
          <ArrowUpDown className="size-3 opacity-40" />
        )}
      </button>
    </TableHead>
  )
}

const ServerTableRow = React.memo(function ServerTableRow({
  server,
  online,
  now,
  showGroupTag,
  showPrice,
  showExpire,
  showTraffic,
  onSelect,
}: {
  server: Server
  online: boolean
  now: number
  showGroupTag: boolean
  showPrice: boolean
  showExpire: boolean
  showTraffic: boolean
  onSelect: (id: string) => void
}) {
  const cpu =
    typeof server.cpu === 'number' && Number.isFinite(server.cpu)
      ? server.cpu
      : 0
  const ram = usedPercent(server.ram_used, server.ram_total)
  const disk = usedPercent(server.disk_used, server.disk_total)
  const limit = trafficLimitBytes(server.traffic_limit)
  const used = trafficUsedBytes(server)
  const trafficPct = trafficPercentRaw(used, limit)
  const expiry = formatExpiry(server.expire_date, now)

  const handleRowClick = (e: React.MouseEvent<HTMLTableRowElement>) => {
    if (e.target instanceof Element && e.target.closest('a, button')) return
    onSelect(server.id)
  }

  return (
    <TableRow
      onClick={handleRowClick}
      className="cursor-pointer transition-colors hover:bg-muted/50"
    >
      <TableCell className="max-w-52">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link
            to={`/server/${encodeURIComponent(server.id)}`}
            state={{ fromDashboard: true }}
            className="min-w-0 truncate font-medium hover:underline"
            title={server.name}
          >
            {server.name}
          </Link>
          {showGroupTag && <ServerGroupTag group={server.server_group} />}
        </div>
        {server.region && (
          <div className="truncate text-xs text-muted-foreground">
            {server.region}
          </div>
        )}
      </TableCell>
      <TableCell>
        <Badge variant={online ? 'success' : 'destructive'}>
          {online && (
            <span
              className="size-1.5 rounded-full bg-[var(--status-online-dot)]"
              aria-hidden="true"
            />
          )}
          {online ? '在线' : '离线'}
        </Badge>
      </TableCell>
      <TableCell className="text-right font-medium tabular-nums">
        {cpu.toFixed(1)}%
      </TableCell>
      <TableCell className="text-right tabular-nums">
        <div className="font-medium">{ram.toFixed(0)}%</div>
        <div className="text-[11px] text-muted-foreground">
          {formatMB(server.ram_used)} / {formatMB(server.ram_total)}
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        <div className="font-medium">{disk.toFixed(0)}%</div>
        <div className="text-[11px] text-muted-foreground">
          {formatMB(server.disk_used)} / {formatMB(server.disk_total)}
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {online ? (
          formatSpeed(server.net_in_speed)
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {online ? (
          formatSpeed(server.net_out_speed)
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      {showTraffic && (
        <TableCell className="text-right tabular-nums">
          <div className="font-medium">
            {limit ? formatTrafficPercent(trafficPct) : '无限'}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {limit
              ? `${formatBytes(used)} / ${formatBytes(limit)}`
              : formatBytes(used)}
          </div>
        </TableCell>
      )}
      {showPrice && (
        <TableCell className="text-right tabular-nums">
          {formatPrice(server.price, server.currency, server.billing_cycle)}
        </TableCell>
      )}
      {showExpire && (
        <TableCell
          className={cn(
            'text-right tabular-nums',
            !expiry.text && 'text-muted-foreground',
            expiry.tone === 'destructive' && 'font-medium text-destructive',
            expiry.tone === 'warning' &&
              'font-medium text-[var(--status-warning-foreground)]'
          )}
        >
          {expiry.text || '—'}
        </TableCell>
      )}
      <TableCell className="text-right tabular-nums">
        {online
          ? formatUptime(server.boot_time, now)
          : server.last_updated
            ? formatUptime(server.boot_time, server.last_updated)
            : '—'}
      </TableCell>
    </TableRow>
  )
})

export function ServerTable({
  servers,
  onlineMap,
  now,
  sortBy = 'default',
  sortDir = 'desc',
  onSort = () => undefined,
  showGroupTag = true,
  showPrice = true,
  showExpire = true,
  showTraffic = true,
}: {
  servers: Server[]
  onlineMap: Map<string, boolean>
  now: number
  sortBy?: SortField
  sortDir?: SortDir
  onSort?: (field: SortableColumn) => void
  showGroupTag?: boolean
  showPrice?: boolean
  showExpire?: boolean
  showTraffic?: boolean
}) {
  const navigate = useNavigate()
  const handleSelect = React.useCallback(
    (id: string) => {
      navigate(`/server/${encodeURIComponent(id)}`, {
        state: { fromDashboard: true },
      })
    },
    [navigate]
  )

  return (
    <div className="surface-card overflow-hidden rounded-xl border shadow-xs">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <SortableHead
              label="节点"
              field="name"
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
              align="left"
            />
            <SortableHead
              label="状态"
              field="status"
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
              align="left"
            />
            <SortableHead
              label="CPU"
              field="cpu"
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
            />
            <SortableHead
              label="内存"
              field="ram"
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
            />
            <SortableHead
              label="磁盘"
              field="disk"
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
            />
            <SortableHead
              label="下行"
              field="netIn"
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
            />
            <SortableHead
              label="上行"
              field="netOut"
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
            />
            {showTraffic && (
              <SortableHead
                label="流量"
                field="traffic"
                sortBy={sortBy}
                sortDir={sortDir}
                onSort={onSort}
              />
            )}
            {showPrice && (
              <SortableHead
                label="价格"
                field="price"
                sortBy={sortBy}
                sortDir={sortDir}
                onSort={onSort}
              />
            )}
            {showExpire && (
              <SortableHead
                label="到期"
                field="expire"
                sortBy={sortBy}
                sortDir={sortDir}
                onSort={onSort}
              />
            )}
            <SortableHead
              label="运行"
              field="uptime"
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={onSort}
            />
          </TableRow>
        </TableHeader>
        <TableBody>
          {servers.map((server) => (
            <ServerTableRow
              key={server.id}
              server={server}
              online={onlineMap.get(server.id) ?? false}
              now={now}
              showGroupTag={showGroupTag}
              showPrice={showPrice}
              showExpire={showExpire}
              showTraffic={showTraffic}
              onSelect={handleSelect}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
