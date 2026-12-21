export type ThemeMode = 'light' | 'dark' | 'system'
export type ViewMode = 'compact' | 'grid' | 'table' | 'ring'
export type CardStyle = 'default' | 'shine' | 'neon'
export type SurfaceMode = 'solid' | 'soft' | 'glass'
export type PingStyle = 'strip' | 'sparkline'

export interface Preferences {
  mode: ThemeMode
  accent: string
  cardStyle: CardStyle
  view: ViewMode
  surface: SurfaceMode
  pingStyle: PingStyle
}

export const DEFAULT_PREFS: Preferences = {
  mode: 'system',
  accent: '',
  cardStyle: 'default',
  view: 'compact',
  surface: 'solid',
  pingStyle: 'strip',
}

export const STORAGE_KEY = 'cfsm-prefs'

const VALID_MODES = new Set<string>(['light', 'dark', 'system'])
const VALID_VIEWS = new Set<string>(['compact', 'grid', 'table', 'ring'])
const VALID_CARD_STYLES = new Set<string>(['default', 'shine', 'neon'])
const VALID_SURFACES = new Set<string>(['solid', 'soft', 'glass'])
const VALID_PING_STYLES = new Set<string>(['strip', 'sparkline'])
const VALID_ACCENTS = new Set<string>([
  '',
  'default',
  'blue',
  'violet',
  'emerald',
  'rose',
  'amber',
  'orange',
  'teal',
])

export function sanitizePreferences(raw: unknown): Preferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS }
  const input = raw as Record<string, unknown>
  return {
    mode:
      typeof input.mode === 'string' && VALID_MODES.has(input.mode)
        ? (input.mode as ThemeMode)
        : DEFAULT_PREFS.mode,
    accent:
      typeof input.accent === 'string' && VALID_ACCENTS.has(input.accent)
        ? input.accent === 'default'
          ? ''
          : input.accent
        : DEFAULT_PREFS.accent,
    cardStyle:
      typeof input.cardStyle === 'string' && VALID_CARD_STYLES.has(input.cardStyle)
        ? (input.cardStyle as CardStyle)
        : DEFAULT_PREFS.cardStyle,
    view:
      typeof input.view === 'string' && VALID_VIEWS.has(input.view)
        ? (input.view as ViewMode)
        : DEFAULT_PREFS.view,
    surface:
      typeof input.surface === 'string' && VALID_SURFACES.has(input.surface)
        ? (input.surface as SurfaceMode)
        : DEFAULT_PREFS.surface,
    pingStyle:
      typeof input.pingStyle === 'string' && VALID_PING_STYLES.has(input.pingStyle)
        ? (input.pingStyle as PingStyle)
        : DEFAULT_PREFS.pingStyle,
  }
}

export function initPreferences(): { prefs: Preferences; hasStored: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null) return { prefs: { ...DEFAULT_PREFS }, hasStored: false }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { prefs: { ...DEFAULT_PREFS }, hasStored: false }
    }
    return { prefs: sanitizePreferences(parsed), hasStored: true }
  } catch {
    return { prefs: { ...DEFAULT_PREFS }, hasStored: false }
  }
}

export function loadPreferences(): Preferences {
  return initPreferences().prefs
}

export function hasStoredPreferences(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null
  } catch {
    return false
  }
}

export function savePreferences(prefs: Preferences) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore storage quota / privacy restrictions */
  }
}

// 把站点 theme_options 映射成偏好（作为“站点默认”）
export function prefsFromThemeOptions(
  options: Record<string, unknown>
): Partial<Preferences> {
  const out: Partial<Preferences> = {}
  if (typeof options.accent === 'string' && VALID_ACCENTS.has(options.accent)) {
    out.accent = options.accent === 'default' ? '' : options.accent
  }
  if (
    typeof options.cardStyle === 'string' &&
    VALID_CARD_STYLES.has(options.cardStyle)
  ) {
    out.cardStyle = options.cardStyle as CardStyle
  }
  if (
    typeof options.surface === 'string' &&
    VALID_SURFACES.has(options.surface)
  ) {
    out.surface = options.surface as SurfaceMode
  }
  if (
    typeof options.pingStyle === 'string' &&
    VALID_PING_STYLES.has(options.pingStyle)
  ) {
    out.pingStyle = options.pingStyle as PingStyle
  }
  return out
}
