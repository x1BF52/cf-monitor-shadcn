import type {
  ApiConfig,
  HistoryPoint,
  Server,
  ServersResponse,
} from './types'

const DEFAULT_TIMEOUT_MS = 15_000

// 同源部署时 API Base = 当前 origin；
// 跨域 / 静态托管时通过 <meta name="apiBase" content="https://..."> 指定（支持逗号分隔多地址故障切换）。
export function resolveApiBases(metaContent?: string, fallbackOrigin?: string): string[] {
  const origin =
    fallbackOrigin ??
    (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8787')
  const meta =
    metaContent ??
    (typeof document !== 'undefined'
      ? document.querySelector('meta[name="apiBase"]')?.getAttribute('content') || ''
      : '')
  const parsed = meta
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => /^https?:\/\//i.test(item))

  return parsed.length > 0 ? parsed : [origin.replace(/\/+$/, '')]
}

export const API_BASES = resolveApiBases()
let activeBase = API_BASES[0] ?? ''

export function getActiveApiBase(): string {
  return activeBase
}

export function isCrossOriginApi(base: string = activeBase): boolean {
  if (typeof window === 'undefined' || !base) return false
  try {
    return new URL(base).origin !== window.location.origin
  } catch {
    return false
  }
}

export function apiUrl(path: string, base: string = activeBase): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${base}${normalized}`
}

export function assetUrl(path: string, base: string = activeBase): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return isCrossOriginApi(base) ? `${base}${normalized}` : normalized
}

export function adminUrl(base: string = activeBase): string {
  return isCrossOriginApi(base) ? `${base}/admin#/admin` : '/admin#/admin'
}

export function wsUrl(path: string, base: string = activeBase): string {
  const url = new URL(apiUrl(path, base))
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}

interface FetchOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

class HttpStatusError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'HttpStatusError'
    this.status = status
  }
}

async function fetchWithTimeout(
  url: string,
  options: FetchOptions = {}
): Promise<Response> {
  const { signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options
  const controller = new AbortController()
  const onAbort = () => controller.abort(signal?.reason)

  if (signal) {
    if (signal.aborted) {
      controller.abort(signal.reason)
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  }

  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timeout after ${timeoutMs}ms`))
  }, timeoutMs)

  try {
    return await fetch(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

async function getJson<T>(
  path: string,
  options: FetchOptions = {}
): Promise<T> {
  const candidates = [
    activeBase,
    ...API_BASES.filter((base) => base !== activeBase),
  ].filter(Boolean)

  let lastError: Error | null = null
  for (const base of candidates) {
    try {
      const res = await fetchWithTimeout(apiUrl(path, base), options)
      if (!res.ok) {
        const err = new HttpStatusError(
          `GET ${path} failed: ${res.status}`,
          res.status
        )
        // 4xx 通常是权限/参数问题，无需切备用源
        if (res.status >= 400 && res.status < 500) {
          throw err
        }
        lastError = err
        continue
      }
      activeBase = base
      return (await res.json()) as T
    } catch (err) {
      if (options.signal?.aborted) {
        throw err
      }
      if (err instanceof HttpStatusError && err.status >= 400 && err.status < 500) {
        throw err
      }
      lastError = err instanceof Error ? err : new Error(String(err))
    }
  }

  throw lastError ?? new Error(`GET ${path} failed`)
}

export const fetchConfig = (options?: FetchOptions) =>
  getJson<ApiConfig>('/api/config', options)

export const fetchServers = (options?: FetchOptions) =>
  getJson<ServersResponse>('/api/servers', options)

export const fetchServer = (id: string, options?: FetchOptions) =>
  getJson<Server>(`/api/server?id=${encodeURIComponent(id)}`, options)

export const fetchHistory = (
  id: string,
  hours: number,
  options?: FetchOptions
) =>
  getJson<HistoryPoint[]>(
    `/api/history/all?id=${encodeURIComponent(id)}&hours=${hours}`,
    options
  )
