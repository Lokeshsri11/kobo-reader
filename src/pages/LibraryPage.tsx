import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Book } from '../types'
import * as repo from '../db/repo'
import { importPdfFile } from '../pdf/importer'
import { importEpubFile } from '../epub/importer'
import { IconPlus, IconSearch, IconSort, IconMore, IconBook, IconDownload, IconTrash, IconEdit, IconUpload, IconPdf, IconDiscover } from '../components/Icons'
import { ImportOverlay } from '../components/ImportOverlay'
import { Dialog } from '../components/Dialog'
import { Sheet } from '../components/Sheet'
import { formatBytes, formatRelative, formatReadTime } from '../utils/format'
import { bytesToBase64 } from '../db/repo'

type SortKey = 'recent' | 'title' | 'progress'

export function LibraryPage({ onOpenBook, onOpenDiscover }: { onOpenBook: (id: string) => void; onOpenDiscover: () => void }) {
  const [books, setBooks] = useState<Book[] | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('recent')
  const [importing, setImporting] = useState<{ name: string; progress: { stage: string; page: number; total: number } } | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [menuBook, setMenuBook] = useState<Book | null>(null)
  const [dialog, setDialog] = useState<null | { kind: 'rename'; book: Book } | { kind: 'delete'; book: Book }>(null)
  const [toast, setToast] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const backupRef = useRef<HTMLInputElement>(null)

  /** Books with saved progress, most-recently-read first (Continue Reading). */
  const continueReading = useMemo(() => {
    if (!books) return []
    return books
      .filter((b) => b.progress && b.progress.percent > 0 && b.progress.percent < 100)
      .sort((a, b) => (b.progress!.updatedAt ?? 0) - (a.progress!.updatedAt ?? 0))
      .slice(0, 5)
  }, [books])

  const refresh = useCallback(() => {
    repo.listBooks().then(setBooks)
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 2600)
  }

  // ---------- import ----------
  const handleFiles = useCallback(async (files: FileList | File[]) => {
    const list = [...files].filter((f) => /\.pdf$/i.test(f.name) || /\.epub$/i.test(f.name) || f.type === 'application/pdf')
    if (!list.length) {
      setImportError('Please choose a PDF or EPUB file.')
      return
    }
    for (const file of list) {
      setImporting({ name: file.name, progress: { stage: 'reading', page: 0, total: 1 } })
      try {
        const isEpub = /\.epub$/i.test(file.name)
        const onProgress = (p: { stage: string; page: number; total: number }) =>
          setImporting({ name: file.name, progress: p })
        const imported = isEpub ? await importEpubFile(file, onProgress) : await importPdfFile(file, onProgress)
        refresh()
        showToast(`“${imported.book.title}” is ready to read`)
        onOpenBook(imported.book.id)
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Import failed. The file may be corrupted or protected.')
      } finally {
        setImporting(null)
      }
    }
  }, [onOpenBook, refresh])

  // ---------- menu actions ----------
  const exportOriginal = async (book: Book) => {
    const f = await repo.getFile(book.id)
    if (!f) return showToast('Original file not found.')
    const url = URL.createObjectURL(f.blob)
    const a = document.createElement('a')
    a.href = url
    a.download = f.name || `${book.title}.${book.format}`
    a.click()
    URL.revokeObjectURL(url)
  }

  const exportBackup = async (book: Book) => {
    const [f, chapters] = await Promise.all([repo.getFile(book.id), repo.getChapters(book.id)])
    let fileBase64: string | null = null
    let fileMime: string | null = null
    if (f) {
      fileBase64 = bytesToBase64(new Uint8Array(await f.blob.arrayBuffer()))
      fileMime = f.mime
    }
    const backup = { version: 1 as const, exportedAt: Date.now(), book, chapters, fileBase64, fileMime }
    const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${book.title.replace(/[^\w\- ]+/g, '').trim() || 'book'}.kobo-backup.json`
    a.click()
    URL.revokeObjectURL(url)
    showToast('Backup exported — keep it somewhere safe')
  }

  const restoreBackup = async (file: File) => {
    try {
      const text = await file.text()
      const backup = JSON.parse(text)
      if (backup?.version !== 1 || !backup?.book?.id) throw new Error('bad file')
      await repo.importBackup(backup)
      refresh()
      showToast(`Restored “${backup.book.title}”`)
    } catch {
      showToast('This does not look like a valid backup file.')
    }
  }

  const doDelete = async (book: Book) => {
    await repo.deleteBook(book.id)
    setDialog(null)
    refresh()
    showToast('Book removed')
  }

  // ---------- derived list ----------
  const visible = useMemo(() => {
    if (!books) return []
    let out = books
    const q = query.trim().toLowerCase()
    if (q) out = out.filter((b) => `${b.title} ${b.author ?? ''}`.toLowerCase().includes(q))
    const sorted = [...out]
    if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title))
    if (sort === 'progress') sorted.sort((a, b) => (b.progress?.percent ?? 0) - (a.progress?.percent ?? 0))
    if (sort === 'recent') sorted.sort((a, b) => (b.lastOpenedAt || b.addedAt) - (a.lastOpenedAt || a.addedAt))
    return sorted
  }, [books, query, sort])

  return (
    <div className="app-shell">
      <div
        className="library"
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files)
        }}
      >
        <div className="library-head">
          <h1 className="wordmark">kobo<span>.</span></h1>
          <button className="icon-btn discover-btn" onClick={onOpenDiscover} aria-label="Discover free books">
            <IconDiscover size={21} />
          </button>
        </div>
        <p className="library-sub">Your private e-reader — everything stays on this device.</p>

        {continueReading.length > 0 && (
          <>
            <p className="set-label" style={{ marginTop: 26, marginBottom: 12 }}>Continue reading</p>
            <div className="continue-row">
              {continueReading.map((b) => (
                <button key={b.id} className="continue-card" onClick={() => onOpenBook(b.id)}>
                  <div className="cc-cover">
                    {b.cover
                      ? <img src={b.cover} alt="" loading="lazy" />
                      : (
                        <div className="cover-fallback">
                          <div className="cf-title" style={{ fontSize: 9 }}>{b.title}</div>
                        </div>
                      )}
                    <span className="cc-pct">{Math.round(b.progress!.percent)}%</span>
                  </div>
                  <div className="cc-body">
                    <div className="cc-title">{b.title}</div>
                    <div className="cc-meta">{b.progress!.chapterTitle ?? `Chapter ${(b.progress!.chapter ?? 0) + 1}`}</div>
                    <div className="cc-meta faint">
                      {b.progress!.page ? `page ${b.progress!.page}` : ''}{b.progress!.page ? ' · ' : ''}{b.totalReadMs ? formatReadTime(b.totalReadMs) : formatRelative(b.progress!.updatedAt)}
                    </div>
                    <div className="book-progress">
                      <span className="bar"><i style={{ width: `${b.progress!.percent}%` }} /></span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}

        <div className="lib-tools" style={{ marginTop: continueReading.length ? 26 : 16 }}>
          <div className="lib-search">
            <IconSearch size={17} />
            <input placeholder="Search your library" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="lib-sort">
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort books">
              <option value="recent">Recent</option>
              <option value="title">Title</option>
              <option value="progress">Progress</option>
            </select>
            <IconSort size={15} />
          </div>
        </div>

        {books === null && <p style={{ color: 'var(--ink-faint)', textAlign: 'center', padding: 40 }}>Loading…</p>}

        {books !== null && visible.length === 0 && books.length === 0 && (
          <div className="empty-state">
            <div className="es-mark">“</div>
            <h2>A reading room of your own</h2>
            <p>Import a PDF or EPUB from Files. It gets rebuilt into comfortable, reflowable pages — like a real e-reader.</p>
            <button className="btn-primary" onClick={() => fileRef.current?.click()}>
              <IconPlus size={18} /> Import your first book
            </button>
            <button className="btn-quiet" style={{ marginTop: 10 }} onClick={onOpenDiscover}>
              <IconDiscover size={16} /> Browse free ebooks
            </button>
            <div className="privacy-note">
              PDFs with scanned pages or complex layouts may read better in Original PDF mode.<br />
              iPhone note: iOS may clear website data after long disuse — export backups of books you love.
            </div>
          </div>
        )}

        {books !== null && books.length > 0 && visible.length === 0 && (
          <p style={{ color: 'var(--ink-faint)', textAlign: 'center', padding: 40 }}>No books match “{query}”.</p>
        )}

        <div className="book-grid">
          {visible.map((b) => (
            <div key={b.id} style={{ display: 'flex', flexDirection: 'column' }}>
              <button className="book-card" onClick={() => onOpenBook(b.id)}>
                <div className="cover-wrap">
                  {b.cover
                    ? <img src={b.cover} alt="" loading="lazy" />
                    : (
                      <div className="cover-fallback">
                        <div className="cf-title">{b.title}</div>
                        <div><hr className="cf-rule" /><div className="cf-author">{b.author ?? b.format.toUpperCase()}</div></div>
                      </div>
                    )}
                  {(b.progress?.percent ?? 0) >= 99.5 && <span className="finished-chip">Finished ✓</span>}
                  <span
                    className="book-menu-btn"
                    role="button"
                    aria-label="Book actions"
                    onClick={(e) => { e.stopPropagation(); setMenuBook(b) }}
                  >
                    <IconMore size={17} />
                  </span>
                </div>
                <div>
                  <div className="book-title">{b.title}</div>
                  <div className="book-author">{b.author ?? '\u00A0'}</div>
                </div>
                <div className="book-progress">
                  <span className="bar"><i style={{ width: `${b.progress?.percent ?? 0}%` }} /></span>
                  <span className="pct">{Math.round(b.progress?.percent ?? 0)}%</span>
                </div>
                <div className="book-author" style={{ fontSize: 11 }}>
                  {b.progress ? `Read ${formatRelative(b.progress.updatedAt)}` : `Added ${formatRelative(b.addedAt)}`}
                  {b.totalReadMs ? ` · ${formatReadTime(b.totalReadMs)}` : ''}
                </div>
              </button>
            </div>
          ))}
        </div>

        {books !== null && books.length > 0 && (
          <>
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 30, gap: 8 }}>
              <button className="btn-quiet" onClick={() => fileRef.current?.click()}>
                <IconPlus size={16} /> Add book
              </button>
              <button className="btn-quiet" onClick={() => backupRef.current?.click()}>
                <IconUpload size={16} /> Restore backup
              </button>
            </div>
            <div className="privacy-note">
              Books live only in this browser’s storage — nothing is ever uploaded.<br />
              Long-press a cover (tap ⋯) to rename, export or delete. iOS may clear site data over time; keep backups of what you love.
            </div>
          </>
        )}
      </div>

      {/* hidden inputs */}
      <input
        ref={fileRef} type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" multiple hidden
        onChange={(e) => { if (e.target.files?.length) handleFiles(e.target.files); e.target.value = '' }}
      />
      <input
        ref={backupRef} type="file" accept=".json,application/json" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) restoreBackup(f); e.target.value = '' }}
      />

      {dragOver && (
        <div className="drop-overlay">
          <div className="drop-card">Drop your PDF or EPUB<br />to add it to the library</div>
        </div>
      )}

      {importing && <ImportOverlay fileName={importing.name} progress={importing.progress} />}

      {importError && (
        <Dialog
          title="Import failed"
          body={importError}
          confirmLabel="OK"
          cancelLabel=""
          onConfirm={() => setImportError(null)}
          onCancel={() => setImportError(null)}
        />
      )}

      {menuBook && (
        <Sheet title={menuBook.title} onClose={() => setMenuBook(null)}>
          <button className="row-item" onClick={() => { setMenuBook(null); setDialog({ kind: 'rename', book: menuBook }) }}>
            <IconEdit size={18} /><span className="ri-main"><span className="ri-title">Rename</span></span>
          </button>
          <button className="row-item" onClick={() => { setMenuBook(null); exportOriginal(menuBook) }}>
            <IconPdf size={18} /><span className="ri-main">
              <span className="ri-title">Export original file</span>
              <span className="ri-sub">{formatBytes(menuBook.originalSize)} · {menuBook.format.toUpperCase()}</span>
            </span>
          </button>
          <button className="row-item" onClick={() => { setMenuBook(null); exportBackup(menuBook) }}>
            <IconDownload size={18} /><span className="ri-main">
              <span className="ri-title">Export backup</span>
              <span className="ri-sub">Progress, bookmarks & content as JSON</span>
            </span>
          </button>
          <button className="row-item row-danger" onClick={() => { setMenuBook(null); setDialog({ kind: 'delete', book: menuBook }) }}>
            <IconTrash size={18} /><span className="ri-main"><span className="ri-title">Delete book</span></span>
          </button>
          <div className="row-item" style={{ pointerEvents: 'none', color: 'var(--ink-faint)', fontSize: 12 }}>
            <IconBook size={18} />
            <span className="ri-main">
              {menuBook.totalChapters} chapters · ~{menuBook.wordCount.toLocaleString()} words · {formatBytes(menuBook.originalSize)}
            </span>
          </div>
        </Sheet>
      )}

      {dialog?.kind === 'rename' && (
        <Dialog
          title="Rename book"
          inputInitial={dialog.book.title}
          inputPlaceholder="Book title"
          onConfirm={(v) => {
            const author = dialog.book.author
            repo.renameBook(dialog.book.id, v || dialog.book.title, author).then(refresh)
            setDialog(null)
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'delete' && (
        <Dialog
          title={`Delete “${dialog.book.title}”?`}
          body="The book, its original file, bookmarks and progress will be removed from this device. This cannot be undone."
          confirmLabel="Delete"
          danger
          onConfirm={() => doDelete(dialog.book)}
          onCancel={() => setDialog(null)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
