/**
 * Unified search across all catalogs: runs sources in parallel, survives
 * individual source failures, dedupes cross-source duplicates, caches
 * results, and applies format/availability filters.
 */
import type { DiscoverBook, SourceError, SourceId, SourceResult } from './types'
import { SOURCE_LABELS } from './types'
import { searchArchive, searchGutenberg, searchOpenLibrary, searchWikisource } from './sources'

export interface DiscoverFilters {
  format: 'any' | 'epub' | 'pdf'
  access: 'any' | 'download' | 'borrow'
}

export const DEFAULT_FILTERS: DiscoverFilters = { format: 'any', access: 'any' }

export interface DiscoverResults {
  books: DiscoverBook[]
  errors: SourceError[]
  hasMore: boolean
  /** true when every source failed — caller should show a connection message */
  allFailed: boolean
}

const CACHE_TTL = 5 * 60 * 1000
const cache = new Map<string, { at: number; res: SourceResult }>()

async function cached(id: SourceId, key: string, run: () => Promise<SourceResult>): Promise<SourceResult> {
  const k = `${id}|${key}`
  const hit = cache.get(k)
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.res
  const res = await run()
  if (cache.size > 200) cache.clear()
  cache.set(k, { at: Date.now(), res })
  return res
}

/** A hung catalog must not block the others — cap every source at 12s. */
const SOURCE_TIMEOUT = 12_000
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error('timed out')), ms)
    p.then(
      (v) => { window.clearTimeout(t); resolve(v) },
      (e) => { window.clearTimeout(t); reject(e) },
    )
  })
}

export function mergeBooks(list: DiscoverBook[]): DiscoverBook[] {
  const out = new Map<string, DiscoverBook>()
  for (const b of list) {
    const existing = out.get(b.key)
    if (!existing) {
      out.set(b.key, { ...b, sources: [...b.sources], formats: [...b.formats] })
      continue
    }
    for (const s of b.sources) {
      if (!existing.sources.some((e) => e.id === s.id)) existing.sources.push(s)
    }
    for (const f of b.formats) {
      if (!existing.formats.some((e) => e.kind === f.kind && e.url === f.url)) existing.formats.push(f)
    }
    existing.borrowUrl = existing.borrowUrl ?? b.borrowUrl
    existing.description = existing.description ?? b.description
    existing.coverUrl = existing.coverUrl ?? b.coverUrl
    existing.license = existing.license ?? b.license
    if (!existing.authors.length && b.authors.length) existing.authors = b.authors
  }
  return [...out.values()]
}

export function applyFilters(books: DiscoverBook[], filters: DiscoverFilters): DiscoverBook[] {
  return books.filter((b) => {
    if (filters.format !== 'any' && !b.formats.some((f) => f.kind === filters.format)) return false
    if (filters.access === 'download' && !b.formats.length) return false
    if (filters.access === 'borrow' && !b.borrowUrl) return false
    return true
  })
}

export async function searchDiscover(
  query: string,
  page: number,
  filters: DiscoverFilters,
  signal?: AbortSignal,
): Promise<DiscoverResults> {
  const q = query.trim()
  const jobs: { id: SourceId; run: () => Promise<SourceResult> }[] = [
    // Gutenberg doubles as the browse view when the query is empty (most-downloaded listing)
    { id: 'gutenberg', run: () => cached('gutenberg', `${q}|${page}`, () => searchGutenberg(q, page, signal)) },
  ]
  if (q) {
    // Wikisource is the only source that can deliver files end-to-end (CORS-friendly API)
    jobs.push({ id: 'wikisource', run: () => cached('wikisource', `${q}|${page}`, () => searchWikisource(q, page, signal)) })
    jobs.push({ id: 'openlibrary', run: () => cached('openlibrary', `${q}|${page}`, () => searchOpenLibrary(q, page, signal)) })
    jobs.push({ id: 'archive', run: () => cached('archive', `${q}|${page}`, () => searchArchive(q, page, signal)) })
  }

  const settled = await Promise.allSettled(jobs.map((j) => withTimeout(j.run(), SOURCE_TIMEOUT)))
  const raw: DiscoverBook[] = []
  const errors: SourceError[] = []
  let hasMore = false
  settled.forEach((s, i) => {
    if (s.status === 'fulfilled') {
      raw.push(...s.value.books)
      hasMore = hasMore || s.value.hasMore
    } else {
      errors.push({ id: jobs[i].id, label: SOURCE_LABELS[jobs[i].id], message: s.reason instanceof Error ? s.reason.message : 'unreachable' })
    }
  })

  return {
    books: applyFilters(mergeBooks(raw), filters),
    errors,
    hasMore,
    allFailed: errors.length === jobs.length,
  }
}
