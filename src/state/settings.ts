import { useSyncExternalStore } from 'react'

export type ThemeName = 'cream' | 'white' | 'sepia' | 'night'

export const THEMES: { id: ThemeName; label: string; swatch: string }[] = [
  { id: 'cream', label: 'Classic', swatch: '#f6f1e7' },
  { id: 'white', label: 'Paper', swatch: '#ffffff' },
  { id: 'sepia', label: 'Sepia', swatch: '#e7dcc3' },
  { id: 'night', label: 'Night', swatch: '#17191d' },
]

export interface FontOption {
  id: string
  label: string
  stack: string
  /** true if bundled (Literata) — hidden when the font files failed to ship */
  bundled?: boolean
}

export const FONTS: FontOption[] = [
  { id: 'literata', label: 'Literata', stack: "'Literata', Georgia, serif", bundled: true },
  { id: 'georgia', label: 'Georgia', stack: "Georgia, 'Times New Roman', serif" },
  { id: 'charter', label: 'Charter', stack: "'Charter', 'Iowan Old Style', 'Bitstream Charter', Georgia, serif" },
  { id: 'system', label: 'System', stack: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
]

export interface ReaderSettings {
  theme: ThemeName
  font: string
  fontSize: number // px
  fontWeight: number // 300 | 400 | 500 | 600
  lineHeight: number // 1.3 – 2.1
  paraSpacing: number // em between paragraphs 0.4 – 1.6
  marginScale: number // 0.5 – 2 multiplies base margin
  align: 'left' | 'justify'
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'cream',
  font: 'literata',
  fontSize: 19,
  fontWeight: 400,
  lineHeight: 1.62,
  paraSpacing: 0.9,
  marginScale: 1,
  align: 'left',
}

const KEY = 'kobo.settings.v1'

let current: ReaderSettings = load()
const listeners = new Set<() => void>()

function load(): ReaderSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    /* corrupted settings — fall back to defaults */
  }
  return DEFAULT_SETTINGS
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    /* storage full / private mode — settings stay in memory */
  }
}

export function getSettings(): ReaderSettings {
  return current
}

export function updateSettings(patch: Partial<ReaderSettings>): void {
  current = { ...current, ...patch }
  persist()
  listeners.forEach((l) => l())
}

export function resetSettings(): void {
  current = DEFAULT_SETTINGS
  persist()
  listeners.forEach((l) => l())
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useSettings(): [ReaderSettings, (p: Partial<ReaderSettings>) => void] {
  const s = useSyncExternalStore(subscribe, getSettings)
  return [s, updateSettings]
}
