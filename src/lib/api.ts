import {
  normalizeConfig,
  normalizeHistoryPoints,
  normalizeServer,
  normalizeServersResponse,
} from './protocol.ts'
import type {
  ApiConfig,
  HistoryPoint,
  Server,
  ServersResponse,
} from './types.ts'

const DEFAULT_TIMEOUT_MS = 15_000

// 与 CF-Server-Monitor 官方前端保持一致的鉴权与 Turnstile 凭证键名
const JWT_STORAGE_KEY = 'jwt_token'
const TURNSTILE_TOKEN_KEY = 'turnstile_token'
const TURNSTILE_VERIFIED_KEY = 'turnstile_verified'

function readStorage(key: string): string {
  try {
    if (typeof localStorage === 'undefined') return ''
    return localStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

function removeStorage(key: string) {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

export function getStoredJwtToken(): string {
  return readStorage(JWT_STORAGE_KEY).trim()
}

export function clearStoredAuth(): void {
  removeStorage(JWT_STORAGE_KEY)
}

export function clearStoredTurnstile(): void {
  removeStorage(TURNSTILE_TOKEN_KEY)
  removeStorage(TURNSTILE_VERIFIED_KEY)
}

function buildAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const jwt = getStoredJwtToken()
  if (jwt) {
    headers.Authorization = `Bearer ${jwt}`
  }
  const turnstileToken = readStorage(TURNSTILE_TOKEN_KEY).trim()
  if (turnstileToken) {
    headers['X-Turnstile-Token'] = turnstileToken
  }
  const turnstileVerified = readStorage(TURNSTILE_VERIFIED_KEY).trim()
  if (turnstileVerified) {
    headers['X-Turnstile-Verified'] = turnstileVerified
  }
  return headers
}

// 同源部署时 API Base = 当前 origin；
// 跨域 / 静态托管时通过 <meta name="apiBase" content="https://..."> 指定（支持逗号分隔多地址故障切换）。
export function resolveApiBases(
  metaContent?: string,
  fallbackOrigin?: string
): string[] {
  const origin =
    fallbackOrigin ??
    (typeof window !== 'undefined'
      ? window.location.origin
      : 'http://127.0.0.1:8787')
  const meta =
    metaContent ??
    (typeof document !== 'undefined'
      ? document.querySelector('meta[name="apiBase"]')?.getAttribute('content') ||
        ''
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
  const jwt = getStoredJwtToken()
  if (jwt && !url.searchParams.has('token')) {
    url.searchParams.set('token', jwt)
  }
  return url.toString()
}

interface FetchOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

export class HttpStatusError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'HttpStatusError'
    this.status = status
  }
}

export function isAuthError(err: unknown): boolean {
  return err instanceof HttpStatusError && err.status === 401
}

export function isForbiddenError(err: unknown): boolean {
  return err instanceof HttpStatusError && err.status === 403
}

// 超时保护覆盖完整的 fetch + 响应体 JSON 读取阶段，防止慢响应体悬挂
async function fetchJsonWithTimeout<T>(
  url: string,
  path: string,
  options: FetchOptions = {}
): Promise<T> {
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
    const res = await fetch(url, {
      headers: buildAuthHeaders(),
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!res.ok) {
      if (res.status === 401) {
        clearStoredAuth()
      } else if (res.status === 403) {
        clearStoredTurnstile()
      }
      throw new HttpStatusError(`GET ${path} failed: ${res.status}`, res.status)
    }
    return (await res.json()) as T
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
      const data = await fetchJsonWithTimeout<T>(
        apiUrl(path, base),
        path,
        options
      )
      activeBase = base
      return data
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

export const fetchConfig = async (options?: FetchOptions) =>
  normalizeConfig(await getJson<ApiConfig>('/api/config', options))

export const fetchServers = async (options?: FetchOptions) =>
  normalizeServersResponse(await getJson<ServersResponse>('/api/servers', options))

export const fetchServer = async (id: string, options?: FetchOptions) =>
  normalizeServer(
    await getJson<Server>(`/api/server?id=${encodeURIComponent(id)}`, options)
  )

export const fetchHistory = async (
  id: string,
  hours: number,
  options?: FetchOptions
) =>
  normalizeHistoryPoints(
    await getJson<HistoryPoint[]>(
      `/api/history/all?id=${encodeURIComponent(id)}&hours=${hours}`,
      options
    )
  )
