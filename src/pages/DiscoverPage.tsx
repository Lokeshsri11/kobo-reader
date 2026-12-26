import { useCallback, useEffect, useRef, useState } from 'react'
import * as repo from '../db/repo'
import { importEpubFile } from '../epub/importer'
import { importPdfFile } from '../pdf/importer'
import type { DiscoverBook } from '../discover/types'
import { DEFAULT_FILTERS, searchDiscover, type DiscoverFilters } from '../discover/search'
import { downloadBook, fetchCoverDataUrl, resolveFormatUrl, slugify } from '../discover/fetchBook'
import { IconAlert, IconBack, IconBook, IconDownload, IconExternal, IconSearch } from '../components/Icons'

type AddState = 'building' | 'downloading-unk' | 'importing' | 'done' | 'error' | number

const SUGGESTIONS = [
  'Pride and Prejudice',
  'Sherlock Holmes',
  'Frankenstein',
  'Dracula',
  'Jane Eyre',
  'The Time Machine',
  'Moby-Dick',
  'Alice in Wonderland',
  'The Odyssey',
  'Charles Dickens',
]

export function DiscoverPage({ onBack, onOpenBook }: { onBack: () => void; onOpenBook: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<DiscoverFilters>(DEFAULT_FILTERS)
  const [books, setBooks] = useState<DiscoverBook[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [allFailed, setAllFailed] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [adding, setAdding] = useState<Record<string, AddState>>({})
  const [addedIds, setAddedIds] = useState<Record<string, string>>({})
  const [toast, setToast] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const reqIdRef = useRef(0)
  const toastTimer = useRef<number | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2800)
  }, [])

  const runSearch = useCallback(async (nextPage: number, replace: boolean) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const reqId = ++reqIdRef.current
    if (replace) setLoading(true)
    else setLoadingMore(true)
    try {
      const res = await searchDiscover(query, nextPage, filters, ctrl.signal)
      if (reqId !== reqIdRef.current) return // a newer search superseded this one
      setBooks((prev) => (replace ? res.books : [...prev, ...res.books]))
      setErrors(res.errors.map((e) => e.label))
      setAllFailed(res.allFailed)
      setHasMore(res.hasMore)
      setPage(nextPage)
    } catch {
      if (reqId === reqIdRef.current && replace) setBooks([])
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [query, filters])

  // debounced search on query/filter change; empty query = suggestion screen, no network
  useEffect(() => {
    if (!query.trim()) {
      reqIdRef.current++
      abortRef.current?.abort()
      setBooks([])
      setErrors([])
      setAllFailed(false)
      setHasMore(false)
      setLoading(false)
      setLoadingMore(false)
      return
    }
    const t = window.setTimeout(() => { void runSearch(1, true) }, 350)
    return () => window.clearTimeout(t)
  }, [query, filters, runSearch])

  const addBook = useCallback(async (book: DiscoverBook) => {
    if (adding[book.key] !== undefined) return
    // EPUB first, then PDF; an advertised format that fails to resolve
    // falls through to the next one
    const candidates = [...book.formats.filter((f) => f.kind === 'epub'), ...book.formats.filter((f) => f.kind === 'pdf')]
    if (!candidates.length) return
    setAdding((s) => ({ ...s, [book.key]: 'downloading-unk' }))
    try {
      let blob: Blob | null = null
      let format = candidates[0]
      const buildable = candidates.find((f) => f.build)
      if (buildable) {
        // e.g. Wikisource: synthesize the EPUB client-side from the API
        format = buildable
        setAdding((s) => ({ ...s, [book.key]: 'building' }))
        blob = await format.build!()
      } else {
        let lastErr: unknown = null
        for (const f of candidates) {
          try {
            const url = await resolveFormatUrl(f)
            blob = await downloadBook(url, (pct) => setAdding((s) => ({ ...s, [book.key]: pct })))
            format = f
            break
          } catch (err) {
            lastErr = err
          }
        }
        if (!blob) throw lastErr ?? new Error('Download failed')
      }
      const file = new File([blob], `${slugify(book.title)}.${format.kind}`, {
        type: format.kind === 'epub' ? 'application/epub+zip' : 'application/pdf',
      })
      setAdding((s) => ({ ...s, [book.key]: 'importing' }))
      const imported =
        format.kind === 'epub' ? await importEpubFile(file) : await importPdfFile(file)
      // EPUBs without an embedded cover get the catalog cover instead
      if (!imported.book.cover && book.coverUrl) {
        const cover = await fetchCoverDataUrl(book.coverUrl)
        if (cover) {
          const patched = { ...imported.book, cover }
          await repo.putBook(patched)
          imported.book = patched
        }
      }
      setAddedIds((s) => ({ ...s, [book.key]: imported.book.id }))
      setAdding((s) => ({ ...s, [book.key]: 'done' }))
      showToast(`“${imported.book.title}” added to your library`)
    } catch (err) {
      setAdding((s) => ({ ...s, [book.key]: 'error' }))
      showToast(err instanceof Error ? err.message : 'Download failed. Try again.')
      window.setTimeout(() => {
        setAdding((s) => {
          const next = { ...s }
          delete next[book.key]
          return next
        })
      }, 2500)
    }
  }, [adding, showToast])

  return (
    <div className="app-shell">
      <div className="discover">
        <div className="discover-head">
          <button className="icon-btn" onClick={onBack} aria-label="Back to library"><IconBack size={21} /></button>
          <h1 className="wordmark">discover<span>.</span></h1>
        </div>
        <p className="library-sub">Free & legal ebooks from public catalogs — added straight to your library.</p>

        <div className="lib-search discover-search">
          <IconSearch size={17} />
          <input
            placeholder="Search title, author, ISBN or subject…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            enterKeyHint="search"
          />
        </div>

        <div className="discover-filters">
          <div className="seg-row" role="group" aria-label="Filter by format">
            {(['any', 'epub', 'pdf'] as const).map((f) => (
              <button
                key={f}
                className={filters.format === f ? 'selected' : ''}
                onClick={() => setFilters((s) => ({ ...s, format: f }))}
              >
                {f === 'any' ? 'Any format' : f.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="seg-row" role="group" aria-label="Filter by availability">
            {(['any', 'download', 'borrow'] as const).map((a) => (
              <button
                key={a}
                className={filters.access === a ? 'selected' : ''}
                onClick={() => setFilters((s) => ({ ...s, access: a }))}
              >
                {a === 'any' ? 'Any access' : a === 'download' ? 'Free download' : 'Borrow'}
              </button>
            ))}
          </div>
        </div>

        {errors.length > 0 && !allFailed && (
          <div className="mode-banner" style={{ margin: '0 0 10px' }}>
            <IconAlert size={17} />
            <span>{errors.join(', ')} {errors.length === 1 ? 'is' : 'are'} unavailable right now — showing results from the remaining catalogs.</span>
          </div>
        )}

        {loading && (
          <div className="discover-list">
            {Array.from({ length: 6 }, (_, i) => <div key={i} className="dc-card dc-skeleton" />)}
          </div>
        )}

        {!loading && !query.trim() && (
          <div className="empty-state">
            <h2>Find your next book</h2>
            <p>Search millions of free, public-domain books — or start with a classic:</p>
            <div className="dc-suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="dc-suggestion" onClick={() => setQuery(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}

        {!loading && allFailed && (
          <div className="empty-state">
            <h2>Can’t reach any catalog</h2>
            <p>Check your internet connection and try again.</p>
          </div>
        )}

        {!loading && !allFailed && books.length === 0 && (
          <div className="empty-state">
            <h2>No results {query.trim() ? `for “${query.trim()}”` : 'yet'}</h2>
            <p>Try a title, author name, ISBN, or a subject like “astronomy”.</p>
          </div>
        )}

        {!loading && books.length > 0 && (
          <div className="discover-list">
            {books.map((b) => (
              <DiscoverCard
                key={b.key}
                book={b}
                state={adding[b.key]}
                onAdd={() => { void addBook(b) }}
                onRead={() => addedIds[b.key] && onOpenBook(addedIds[b.key])}
              />
            ))}
          </div>
        )}

        {!loading && hasMore && books.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
            <button className="btn-quiet" onClick={() => void runSearch(page + 1, false)} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}

        <div className="privacy-note" style={{ marginTop: 22 }}>
          Direct downloads are offered only when a catalog’s license permits them.<br />
          Lending-only books link to the source’s official borrowing process.
        </div>
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

function DiscoverCard({ book, state, onAdd, onRead }: {
  book: DiscoverBook
  state: AddState | undefined
  onAdd: () => void
  onRead: () => void
}) {
  const downloadable = book.formats.length > 0
  return (
    <div className="dc-card">
      <div className="dc-cover">
        {book.coverUrl
          ? <img src={book.coverUrl} alt="" loading="lazy" onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden' }} />
          : null}
        <div className="dc-cover-fallback" aria-hidden={!!book.coverUrl}>
          <span>{book.title.split(/\s+/).slice(0, 4).join(' ')}</span>
        </div>
      </div>
      <div className="dc-main">
        <div className="dc-title">{book.title}</div>
        {book.authors.length > 0 && <div className="dc-authors">{book.authors.join(', ')}</div>}
        {book.description && <div className="dc-desc">{book.description}</div>}
        <div className="dc-badges">
          <span className="dc-badge">{book.sources.map((s) => s.label).join(' · ')}</span>
          {[...new Set(book.formats.map((f) => f.kind))].map((kind) => (
            <span key={kind} className="dc-badge dc-badge-format">{kind.toUpperCase()}</span>
          ))}
          {downloadable
            ? <span className="dc-badge dc-badge-free">Free download</span>
            : <span className="dc-badge dc-badge-borrow">Read online / borrow</span>}
          {book.license && <span className="dc-badge dc-badge-license">{book.license}</span>}
        </div>
        <div className="dc-actions">
          {downloadable && state === undefined && (
            <button className="btn-primary dc-add" onClick={onAdd}>
              <IconDownload size={15} /> Add to library
            </button>
          )}
          {typeof state === 'number' && (
            <span className="dc-progress"><i style={{ width: `${Math.max(4, state)}%` }} /></span>
          )}
          {state === 'building' && <span className="dc-note">Building your ebook…</span>}
          {state === 'downloading-unk' && <span className="dc-note">Downloading…</span>}
          {state === 'importing' && <span className="dc-note">Importing…</span>}
          {state === 'error' && <span className="dc-note dc-note-error">Download failed</span>}
          {state === 'done' && (
            <button className="btn-quiet dc-add" onClick={onRead}>
              <IconBook size={15} /> Read now
            </button>
          )}
          {book.borrowUrl && (
            <a className="btn-quiet dc-add" href={book.borrowUrl} target="_blank" rel="noreferrer">
              <IconExternal size={14} /> {downloadable ? 'Source page' : 'Read / borrow'}
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
