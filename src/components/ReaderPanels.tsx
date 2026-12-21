import { useMemo, useState } from 'react'
import { Sheet } from './Sheet'
import { IconBookmark, IconHighlight, IconTrash } from './Icons'
import type { Book, Chapter } from '../types'

// ---------- table of contents (with bookmarks & highlights tabs) ----------

export function TocSheet({ chapters, current, onPick, book, onOpen, onRemoveBookmark, onRemoveHighlight, onClose }: {
  chapters: Chapter[]
  current: number
  onPick: (chapterIndex: number) => void
  book: Book
  onOpen: (chapterIndex: number, paraId: string) => void
  onRemoveBookmark: (id: string) => void
  onRemoveHighlight: (id: string) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'chapters' | 'marks'>('chapters')
  const chapterTitle = (idx: number) => chapters[idx]?.title ?? `Chapter ${idx + 1}`

  return (
    <Sheet title="Contents" onClose={onClose}>
      <div className="seg-row" style={{ marginBottom: 10 }}>
        <button className={tab === 'chapters' ? 'selected' : ''} onClick={() => setTab('chapters')}>
          Chapters ({chapters.length})
        </button>
        <button className={tab === 'marks' ? 'selected' : ''} onClick={() => setTab('marks')}>
            Bookmarks ({book.bookmarks.length})
        </button>
      </div>

      {tab === 'chapters' && chapters.map((c) => (
        <button
          key={c.index}
          className={`toc-item ${c.index === current ? 'current' : ''}`}
          onClick={() => onPick(c.index)}
        >
          <span className="t-num">{String(c.index + 1).padStart(2, '0')}</span>
          <div className="t-title">{c.title}</div>
        </button>
      ))}

      {tab === 'marks' && (
        <>
          {book.bookmarks.length === 0 && book.highlights.length === 0 && (
            <div className="search-empty">No bookmarks yet. Tap the bookmark icon while reading.</div>
          )}
          {book.bookmarks.map((b) => (
            <div className="row-item" key={b.id}>
              <IconBookmark filled size={18} />
              <button className="ri-main" style={{ textAlign: 'left' }} onClick={() => onOpen(b.chapter, b.paraId)}>
                <div className="ri-title">{b.snippet}</div>
                <div className="ri-sub">
                  {b.chapterTitle} · p.{b.page}{b.origPage ? ` · PDF p.${b.origPage}` : ''}
                </div>
              </button>
              <button className="icon-btn" onClick={() => onRemoveBookmark(b.id)} aria-label="Delete bookmark">
                <IconTrash size={17} />
              </button>
            </div>
          ))}
          {book.highlights.map((h) => (
            <div className="row-item" key={h.id}>
              <IconHighlight size={18} />
              <button className="ri-main" style={{ textAlign: 'left' }} onClick={() => onOpen(h.chapter, h.paraId)}>
                <div className="ri-title">“{h.text.length > 110 ? h.text.slice(0, 110) + '…' : h.text}”</div>
                <div className="ri-sub">{chapterTitle(h.chapter)}</div>
              </button>
              <button className="icon-btn" onClick={() => onRemoveHighlight(h.id)} aria-label="Delete highlight">
                <IconTrash size={17} />
              </button>
            </div>
          ))}
        </>
      )}
    </Sheet>
  )
}

// ---------- search within book ----------

interface SearchHit {
  chapter: number
  chapterTitle: string
  paraId: string
  before: string
  match: string
  after: string
}

export function SearchSheet({ chapters, onPick, onClose }: {
  chapters: Chapter[]
  onPick: (chapterIndex: number, paraId: string) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const hits = useMemo<SearchHit[]>(() => {
    const query = q.trim().toLowerCase()
    if (query.length < 2) return []
    const out: SearchHit[] = []
    for (const c of chapters) {
      for (const p of c.paragraphs) {
        const idx = p.text.toLowerCase().indexOf(query)
        if (idx >= 0) {
          const start = Math.max(0, idx - 42)
          out.push({
            chapter: c.index,
            chapterTitle: c.title,
            paraId: p.id,
            before: (start > 0 ? '…' : '') + p.text.slice(start, idx),
            match: p.text.slice(idx, idx + query.length),
            after: p.text.slice(idx + query.length, idx + query.length + 64) + '…',
          })
          if (out.length > 80) return out
        }
      }
    }
    return out
  }, [q, chapters])

  return (
    <Sheet title="Search in book" onClose={onClose}>
      <div className="search-bar">
        <input
          autoFocus
          placeholder="Search this book…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {q.trim().length >= 2 && hits.length === 0 && <div className="search-empty">No matches found.</div>}
      {hits.map((h, i) => (
        <button key={i} className="search-hit" onClick={() => onPick(h.chapter, h.paraId)}>
          <div className="sh-loc">{h.chapterTitle}</div>
          <div className="sh-snippet">
            {h.before}
            <b>{h.match}</b>
            {h.after}
          </div>
        </button>
      ))}
    </Sheet>
  )
}
