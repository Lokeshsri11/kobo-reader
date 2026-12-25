import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Book, Chapter, Highlight } from '../types'
import * as repo from '../db/repo'
import { useSettings, FONTS } from '../state/settings'
import { measurePages, paraIdForPage, pageForParaId, xForPage, firstCharOnPage, pageOfChar, type PageMetrics } from '../reader/paginate'
import { IconBack, IconBookmark, IconToc, IconSearch, IconTypography, IconPdf, IconBook, IconHighlight, IconAlert } from '../components/Icons'
import { SettingsSheet } from '../components/SettingsSheet'
import { TocSheet, SearchSheet } from '../components/ReaderPanels'
import { PdfView } from '../components/PdfView'
import { uid } from '../utils/id'

type SheetKind = 'toc' | 'settings' | 'search' | null
type Mode = 'reflow' | 'pdf'
type HighlightColor = 'yellow' | 'green' | 'pink' | 'blue'

const HL_COLORS: Record<HighlightColor, string> = {
  yellow: 'rgba(222, 176, 62, 0.5)',
  green: 'rgba(96, 190, 130, 0.42)',
  pink: 'rgba(238, 130, 152, 0.42)',
  blue: 'rgba(98, 155, 232, 0.42)',
}

export function ReaderPage({ bookId, onExit }: { bookId: string; onExit: () => void }) {
  const [book, setBook] = useState<Book | null>(null)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [chapter, setChapter] = useState(0)
  const [page, setPage] = useState(0)
  const [pageCount, setPageCount] = useState(1)
  const [sheet, setSheet] = useState<SheetKind>(null)
  const [mode, setMode] = useState<Mode>('reflow')
  const [chrome, setChrome] = useState(true)
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null)
  const [pdfPage, setPdfPage] = useState(1)
  const [literataOk, setLiterataOk] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [flashPara, setFlashPara] = useState<string | null>(null)
  const [hlPop, setHlPop] = useState<{ x: number; y: number; text: string; paraId: string } | null>(null)
  const [settings] = useSettings()

  const viewportRef = useRef<HTMLDivElement>(null)
  const flowRef = useRef<HTMLDivElement>(null)
  const metricsRef = useRef<PageMetrics | null>(null)
  const lastPaginatedRef = useRef<{ w: number; h: number } | null>(null)
  const paginatingRef = useRef(false)
  const repaginateQueuedRef = useRef(false)
  const pendingAnchorRef = useRef<{ paraId: string; charOffset: number; resume?: boolean } | 'last' | null>(null)
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const saveTimer = useRef<number | null>(null)
  const bookRef = useRef<Book | null>(null)
  bookRef.current = book
  // refs mirroring state so lifecycle/periodic saves never use stale closures
  const pageRef = useRef(0)
  const chapterRef = useRef(0)
  const chaptersRef = useRef<Chapter[]>([])
  const ordinalsRef = useRef<{ prefix: number[]; total: number }>({ prefix: [], total: 1 })
  pageRef.current = page
  chapterRef.current = chapter
  chaptersRef.current = chapters

  const toastTimer = useRef<number | null>(null)
  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2200)
  }, [])

  // ---------- load ----------
  useEffect(() => {
    let alive = true
    ;(async () => {
      const b = await repo.getBook(bookId)
      if (!b || !alive) return
      const chs = await repo.getChapters(bookId)
      setBook(b)
      setChapters(chs)
      if (b.format === 'pdf' && b.quality === 'poor') setMode('pdf')
      if (b.progress && b.progress.paraId) {
        const clamped = Math.min(b.progress.chapter, Math.max(0, chs.length - 1))
        setChapter(clamped)
        pendingAnchorRef.current = { paraId: b.progress.paraId, charOffset: b.progress.charOffset ?? 0, resume: true }
      }
      repo.saveLastOpened(bookId)
      const f = await repo.getFile(bookId)
      if (alive && f) setPdfBlob(f.blob)
    })()
    return () => { alive = false }
  }, [bookId])

  // ---------- reading time tracking ----------
  const readMsRef = useRef(0)
  useEffect(() => {
    const flush = () => {
      const b = bookRef.current
      const delta = readMsRef.current
      readMsRef.current = 0
      if (b && delta > 0) void repo.addReadTime(b.id, delta)
    }
    const iv = window.setInterval(() => {
      if (document.visibilityState === 'visible') readMsRef.current += 1000
      if (readMsRef.current >= 30000) flush()
    }, 1000)
    const onHidden = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.clearInterval(iv)
      document.removeEventListener('visibilitychange', onHidden)
      flush()
    }
  }, [])

  // ---------- Literata availability (bundled font loads lazily) ----------
  useEffect(() => {
    document.fonts.load('16px Literata').then(() => setLiterataOk(document.fonts.check('16px Literata')))
  }, [])

  // ---------- landscape: hide chrome, show a two-page spread ----------
  const modeRef = useRef<Mode>(mode)
  modeRef.current = mode
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > window.innerHeight && modeRef.current === 'reflow') setChrome(false)
      else setChrome(true)
    }
    window.addEventListener('resize', onResize)
    onResize()
    return () => window.removeEventListener('resize', onResize)
  }, [mode])

  // ---------- typography CSS vars ----------
  const fontStack = useMemo(
    () => FONTS.find((f) => f.id === settings.font)?.stack ?? 'Georgia, serif',
    [settings.font],
  )
  const mh = Math.round(Math.min(56, Math.max(14, 26 * settings.marginScale)))
  const mv = Math.round(Math.min(34, Math.max(10, 12 + mh * 0.35)))

  useEffect(() => {
    const flow = flowRef.current
    if (!flow) return
    flow.style.fontFamily = fontStack
    flow.style.fontSize = `${settings.fontSize}px`
    flow.style.fontWeight = settings.font === 'literata' ? String(settings.fontWeight) : '400'
    flow.style.lineHeight = String(settings.lineHeight)
    flow.style.textAlign = settings.align
    flow.style.setProperty('--para-gap', `${settings.paraSpacing}em`)
    // re-apply when chapters load — the flow element mounts with them
  }, [settings, fontStack, mode, chapters])

  // ---------- pagination (re-runs on chapter, settings, resize) ----------
  // what the next pagination should do when it has no pending anchor:
  // 'keep' = preserve position via anchors (resizes, redundant re-runs)
  const desiredStartRef = useRef<'anchor' | 'zero' | 'last' | 'keep'>('keep')

  const paginate = useCallback(async () => {
    // serialize: a concurrent paginate would consume the pending anchor and
    // reset the restored page (the resume bug)
    if (paginatingRef.current) {
      repaginateQueuedRef.current = true
      return
    }
    paginatingRef.current = true
    try {
      const flow = flowRef.current
      const viewport = viewportRef.current
      if (!flow || !viewport || !chapters.length) return
      // make sure the bundled Literata is actually loaded before measuring,
      // otherwise fresh loads measure with the fallback font and pages shift
      await Promise.all([
        document.fonts.load('400 16px Literata'),
        document.fonts.load('italic 16px Literata'),
        document.fonts.ready,
      ])
      flow.style.columnWidth = `${flow.clientWidth}px`
      // force reflow before measuring
      void flow.offsetWidth
      const m = measurePages(flow)
      metricsRef.current = m
      lastPaginatedRef.current = { w: viewport.clientWidth, h: viewport.clientHeight }
      setPageCount(m.pageCount)

      let target: number
      let resumeAnchor: string | null = null
      const pending = pendingAnchorRef.current
      const desired = desiredStartRef.current
      desiredStartRef.current = 'keep'

      if (pending === 'last') {
        target = m.pageCount - 1
      } else if (pending) {
        target = pageForParaId(flow, pending.paraId, m) ?? 0
        if (pending.charOffset > 0) {
          // refine to the exact page showing that character (paragraph may span pages)
          const el = flow.querySelector<HTMLElement>(`[data-pid="${CSS.escape(pending.paraId)}"]`)
          const refined = el ? pageOfChar(el, pending.charOffset, m) : null
          if (refined !== null && refined >= target) target = refined
        }
        if (pending.resume) {
          resumeAnchor = pending.paraId
          showToast(`Resumed — page ${target + 1} of ${m.pageCount}`)
        }
      } else if (desired === 'zero') {
        target = 0
      } else if (desired === 'last') {
        target = m.pageCount - 1
      } else {
        // 'keep' — preserve the current reading position through this re-pagination
        const pageNum = Math.min(pageRef.current, m.pageCount - 1)
        const anchorId = paraIdForPage(flow, pageNum, m)
        target = anchorId ? (pageForParaId(flow, anchorId, m) ?? pageNum) : pageNum
        if (anchorId) {
          const el = flow.querySelector<HTMLElement>(`[data-pid="${CSS.escape(anchorId)}"]`)
          const co = el ? (firstCharOnPage(el, pageNum, m) ?? 0) : 0
          if (co > 0) {
            const refined = el ? pageOfChar(el, co, m) : null
            if (refined !== null && refined >= target) target = refined
          }
        }
      }
      pendingAnchorRef.current = null
      if (resumeAnchor) {
        setFlashPara(resumeAnchor)
        window.setTimeout(() => setFlashPara(null), 2600)
      }
      setPage(Math.min(target, m.pageCount - 1))
      flow.style.transform = `translateX(${xForPage(Math.min(target, m.pageCount - 1), m)}px)`
    } finally {
      paginatingRef.current = false
      if (repaginateQueuedRef.current) {
        repaginateQueuedRef.current = false
        void paginate()
      }
    }
  }, [chapters, showToast])

  useEffect(() => {
    let cancelled = false
    setPage(0)
    metricsRef.current = null
    const t = window.setTimeout(() => { if (!cancelled) paginate() }, 20)
    return () => { cancelled = true; window.clearTimeout(t) }
  }, [chapter, mode, paginate])

  // re-paginate when typography or viewport size changes
  useEffect(() => {
    if (mode !== 'reflow') return
    const viewport = viewportRef.current
    if (!viewport) return
    const ro = new ResizeObserver(() => {
      const size = { w: viewport.clientWidth, h: viewport.clientHeight }
      const last = lastPaginatedRef.current
      // ignore the initial observe + redundant fires — only real size changes repaginate
      if (last && last.w === size.w && last.h === size.h) return
      // 'keep' mode: paginate() preserves the position through the size change
      paginate()
    })
    ro.observe(viewport)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paginate, mode, page])

  // typography changes re-flow content but don't resize the viewport, so the
  // ResizeObserver never fires — repaginate explicitly ('keep' mode preserves
  // the reading position through the change via content anchors)
  useEffect(() => {
    if (mode !== 'reflow' || !chapters.length) return
    void paginate()
  }, [settings.fontSize, settings.font, settings.fontWeight, settings.lineHeight, settings.paraSpacing, settings.marginScale, settings.align, mode, chapters.length, paginate])

  // apply transform on page change
  useEffect(() => {
    const flow = flowRef.current
    if (!flow || !metricsRef.current || mode !== 'reflow') return
    const clamped = Math.min(page, metricsRef.current.pageCount - 1)
    flow.style.transform = `translateX(${xForPage(clamped, metricsRef.current)}px)`
  }, [page, mode, pageCount])

  // ---------- paragraph ordinals for stable progress ----------
  const ordinals = useMemo(() => {
    const prefix: number[] = []
    let acc = 0
    for (const c of chapters) {
      prefix.push(acc)
      acc += c.paragraphs.length
    }
    return { prefix, total: Math.max(1, acc) }
  }, [chapters])
  ordinalsRef.current = ordinals

  // ---------- stable anchor & persistence ----------
  // A position is stored as {chapter, paraId, charOffset, page, percent}:
  // chapter + paragraph id + character offset are the stable content anchors;
  // the rendered page is a display hint. Restoring re-derives the page.

  const currentAnchor = useCallback((): { paraId: string | null; idx: number; charOffset: number } => {
    const flow = flowRef.current
    const m = metricsRef.current
    const pg = pageRef.current
    const chIdx = chapterRef.current
    if (!flow || !m) return { paraId: null, idx: 0, charOffset: 0 }
    const pageNum = Math.min(pg, m.pageCount - 1)
    const paraId = paraIdForPage(flow, pageNum, m)
    const ch = chaptersRef.current[chIdx]
    const idx = ch ? ch.paragraphs.findIndex((p) => p.id === paraId) : 0
    let charOffset = 0
    if (paraId) {
      const el = flow.querySelector<HTMLElement>(`[data-pid="${CSS.escape(paraId)}"]`)
      if (el) charOffset = firstCharOnPage(el, pageNum, m) ?? 0
    }
    return { paraId, idx: idx < 0 ? 0 : idx, charOffset }
  }, [])

  const persistPosition = useCallback(async () => {
    const b = bookRef.current
    const flow = flowRef.current
    const m = metricsRef.current
    if (!b || !flow || !m || !chaptersRef.current.length) return
    const chIdx = chapterRef.current
    const { paraId, idx, charOffset } = currentAnchor()
    const o = ordinalsRef.current
    const percent = Math.min(100, (((o.prefix[chIdx] ?? 0) + idx) / o.total) * 100)
    await repo.saveProgress(b.id, {
      chapter: chIdx,
      paraId: paraId ?? '',
      charOffset,
      page: pageRef.current + 1,
      chapterTitle: chaptersRef.current[chIdx]?.title ?? `Chapter ${chIdx + 1}`,
      percent,
      updatedAt: Date.now(),
    })
  }, [currentAnchor])

  // save on page/chapter change (debounced — typing through pages shouldn't thrash IndexedDB)
  useEffect(() => {
    if (!book || !chapters.length || mode !== 'reflow') return
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => { void persistPosition() }, 500)
    return () => { if (saveTimer.current) window.clearTimeout(saveTimer.current) }
  }, [page, chapter, pageCount, book, chapters, mode, persistPosition])

  // periodic backup save while reading
  useEffect(() => {
    const iv = window.setInterval(() => {
      if (document.visibilityState === 'visible') void persistPosition()
    }, 20000)
    return () => window.clearInterval(iv)
  }, [persistPosition])

  // flush when the app goes to background, is closed, or unmounts
  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === 'hidden') void persistPosition() }
    const onPageHide = () => { void persistPosition() }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
      void persistPosition() // unmount flush (back to library)
    }
  }, [persistPosition])

  // ---------- navigation ----------
  const go = useCallback((dir: 1 | -1) => {
    if (sheet) return
    const m = metricsRef.current
    if (!m) return
    setChrome(true)
    if (dir === 1) {
      if (page < m.pageCount - 1) setPage(page + 1)
      else if (chapter < chapters.length - 1) {
        pendingAnchorRef.current = null
        desiredStartRef.current = 'zero'
        setChapter(chapter + 1)
        setPage(0)
      } else showToast('End of book')
    } else {
      if (page > 0) setPage(page - 1)
      else if (chapter > 0) {
        pendingAnchorRef.current = 'last'
        setChapter(chapter - 1)
        setPage(0)
      }
    }
  }, [page, chapter, chapters.length, sheet, showToast])

  // keyboard (desktop)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); go(1) }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1) }
      else if (e.key === 'b' && !sheet) toggleBookmark()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go, sheet, chapter, page])

  // ---------- gestures & tap zones ----------
  const onPointerDown = (e: React.PointerEvent) => {
    pointerRef.current = { x: e.clientX, y: e.clientY }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const p = pointerRef.current
    pointerRef.current = null
    const viewport = viewportRef.current
    if (!p || !viewport) return

    // text selection → highlight popup, no navigation
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed && flowRef.current?.contains(sel.anchorNode)) {
      const text = sel.toString().trim()
      const node = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement
      const paraEl = node?.closest('[data-pid]') as HTMLElement | null
      if (text.length > 2 && paraEl?.dataset.pid) {
        const rect = sel.getRangeAt(0).getBoundingClientRect()
        setHlPop({ x: Math.min(window.innerWidth - 150, Math.max(16, rect.left + rect.width / 2 - 70)), y: Math.max(12, rect.top - 46), text: text.slice(0, 280), paraId: paraEl.dataset.pid })
        return
      }
    }

    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      go(dx < 0 ? 1 : -1)
      return
    }
    if (Math.hypot(dx, dy) > 14) return // it was a drag/scroll

    const rect = viewport.getBoundingClientRect()
    const relX = (e.clientX - rect.left) / rect.width
    if (relX < 0.28) go(-1)
    else if (relX > 0.72) go(1)
    else setChrome((c) => !c)
  }

  // ---------- bookmarks ----------
  const anchorPara = useMemo(() => {
    if (!chapters[chapter]) return null
    return chapters[chapter].paragraphs.find((p) => p.id === currentAnchor().paraId) ?? null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapters, chapter, page, pageCount])

  const currentBookmark = useMemo(
    () => book?.bookmarks.find((b) => b.chapter === chapter && b.paraId === anchorPara?.id) ?? null,
    [book, chapter, anchorPara],
  )

  const toggleBookmark = useCallback(async () => {
    const b = bookRef.current
    const anchor = currentAnchor()
    const para = chapters[chapter]?.paragraphs.find((p) => p.id === anchor.paraId)
    if (!b || !para) return
    const existing = b.bookmarks.find((x) => x.chapter === chapter && x.paraId === para.id)
    if (existing) {
      await repo.removeBookmark(b.id, existing.id)
      showToast('Bookmark removed')
    } else {
      await repo.addBookmark(b.id, {
        id: uid(),
        chapter,
        paraId: para.id,
        snippet: para.text.slice(0, 90) || para.kind.toUpperCase(),
        chapterTitle: chapters[chapter]?.title ?? `Chapter ${chapter + 1}`,
        page: pageRef.current + 1,
        origPage: para.page,
        createdAt: Date.now(),
      })
      showToast('Bookmarked')
    }
    const updated = await repo.getBook(b.id)
    if (updated) setBook(updated)
  }, [chapters, chapter, currentAnchor, showToast])

  // ---------- highlights ----------
  const addHighlight = async (color: HighlightColor) => {
    const b = bookRef.current
    if (!b || !hlPop) return
    const hl: Highlight = { id: uid(), chapter, paraId: hlPop.paraId, text: hlPop.text, color, createdAt: Date.now() }
    await repo.addHighlight(b.id, hl)
    window.getSelection()?.removeAllRanges()
    setHlPop(null)
    showToast('Highlighted')
    const updated = await repo.getBook(b.id)
    if (updated) setBook(updated)
  }

  // ---------- mode switching ----------
  const switchMode = (next: Mode) => {
    if (next === mode) return
    if (next === 'pdf') {
      const para = anchorPara
      setPdfPage(para?.page ?? 1)
      setMode('pdf')
    } else {
      // map pdf page back to the chapter that contains it
      if (pdfPage > 1) {
        let target = chapter
        chapters.forEach((c, i) => {
          const pages = c.paragraphs.map((p) => p.page ?? 0).filter(Boolean)
          if (pages.length && Math.min(...pages) <= pdfPage) target = i
        })
        if (target !== chapter) { setChapter(target); pendingAnchorRef.current = null; desiredStartRef.current = 'zero' }
      }
      setMode('reflow')
    }
  }

  const jumpTo = (chIdx: number, paraId?: string) => {
    pendingAnchorRef.current = paraId ? { paraId, charOffset: 0 } : null
    desiredStartRef.current = paraId ? 'anchor' : 'zero'
    setChapter(chIdx)
    setPage(0)
    setSheet(null)
    setChrome(true)
  }

  // ---------- render helpers ----------
  const chapterTitle = chapters[chapter]?.title ?? ''
  const marksByPara = useMemo(() => {
    const map = new Map<string, { text: string; color: HighlightColor }[]>()
    for (const h of book?.highlights ?? []) {
      if (h.chapter !== chapter) continue
      const list = map.get(h.paraId) ?? []
      list.push({ text: h.text, color: h.color ?? 'yellow' })
      map.set(h.paraId, list)
    }
    return map
  }, [book, chapter])

  if (!book) {
    return <div className="reader"><div className="reader-loading">Opening book…</div></div>
  }

  const percent = Math.min(100, ((ordinals.prefix[chapter] ?? 0) + (chapters[chapter] ? Math.min(currentAnchor().idx + 1, chapters[chapter].paragraphs.length) : 0)) / ordinals.total * 100)
  void percent

  return (
    <div className={`reader ${chrome ? '' : 'no-chrome'}`}>
      <header className="reader-header">
        <button className="icon-btn" onClick={onExit} aria-label="Back to library"><IconBack size={21} /></button>
        <div className="rh-title">{book.title}</div>
        <button
          className={`icon-btn ${mode === 'pdf' ? 'active' : ''}`}
          onClick={() => switchMode(mode === 'pdf' ? 'reflow' : 'pdf')}
          aria-label={mode === 'pdf' ? 'Switch to reading mode' : 'Switch to original PDF'}
        >
          {mode === 'pdf' ? <IconBook size={19} /> : <IconPdf size={19} />}
        </button>
        <button className="icon-btn" onClick={() => setSheet('toc')} aria-label="Contents"><IconToc size={20} /></button>
        <button className="icon-btn" onClick={() => setSheet('search')} aria-label="Search"><IconSearch size={19} /></button>
        <button
          className={`icon-btn ${currentBookmark ? 'active' : ''}`}
          onClick={toggleBookmark}
          aria-label="Bookmark this page"
        >
          <IconBookmark size={19} filled={!!currentBookmark} />
        </button>
        <button className="icon-btn" onClick={() => setSheet('settings')} aria-label="Reading settings"><IconTypography size={20} /></button>
      </header>

      {mode === 'pdf' ? (
        <>
          {(book.quality !== 'good') && (
            <div className="mode-banner">
              <IconAlert size={17} />
              <span>
                {book.quality === 'poor'
                  ? 'Reflow found little readable text — this book is likely scanned. Reading the original PDF is recommended.'
                  : 'This layout converts imperfectly (tables/formulas). Switch back anytime.'}
              </span>
            </div>
          )}
          {pdfBlob
            ? <PdfView blob={pdfBlob} initialPage={pdfPage} onNavigate={setPdfPage} />
            : <div className="reader-loading">Loading original file…</div>}
        </>
      ) : (
        <>
          {(book.quality === 'fair') && chrome && (
            <div className="mode-banner" style={{ marginTop: 0 }}>
              <IconAlert size={17} />
              <span>Complex layout — some paragraphs may look imperfect. Tap the PDF icon to view the original.</span>
            </div>
          )}
          <div
            className="rv-viewport"
            ref={viewportRef}
            style={{ ['--rv-mh' as string]: `${mh}px`, ['--rv-mv' as string]: `${mv}px`, padding: `${mv + (chrome ? 4 : 0)}px calc(${mh}px + var(--safe-left)) ${mv}px calc(${mh}px + var(--safe-right))` }}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
          >
            {!metricsRef.current && <div className="reader-loading"><span className="dot-pulse"><i /><i /><i /></span> Laying out pages…</div>}
            <div className="rv-flow" ref={flowRef}>
              {chapters[chapter]?.paragraphs.map((p, i) => {
                const Tag = (p.kind === 'h1' ? 'h1' : p.kind === 'h2' ? 'h2' : 'p') as 'h1'
                const marks = marksByPara.get(p.id) ?? []
                return (
                  <Tag
                    key={p.id}
                    data-pid={p.id}
                    data-first={i === 0 ? 'true' : undefined}
                    className={p.id === flashPara ? 'para-flash' : undefined}
                    style={p.kind === 'p' ? { marginBottom: 'var(--para-gap)' } : undefined}
                  >
                    {marks.length ? renderWithMarks(p.text, marks) : p.text}

                  </Tag>
                )
              })}
            </div>
          </div>

          {hlPop && (
            <div className="hl-pop" style={{ left: hlPop.x, top: hlPop.y }}>
              <span className="hl-dots">
                {(['yellow', 'green', 'pink', 'blue'] as const).map((c) => (
                  <button
                    key={c}
                    className="hl-dot"
                    style={{ background: HL_COLORS[c] }}
                    aria-label={`Highlight ${c}`}
                    onClick={() => addHighlight(c)}
                  />
                ))}
              </span>
              <button className="hl-apply" onClick={() => addHighlight('yellow')}>
                <IconHighlight size={14} /> Highlight
              </button>
              <button className="hl-dismiss" onClick={() => { window.getSelection()?.removeAllRanges(); setHlPop(null) }}>✕</button>
            </div>
          )}
        </>
      )}

      {mode === 'reflow' && (
        <footer className="reader-footer">
          <div className="rf-progress"><i style={{ width: `${progressPercent()}%` }} /></div>
          <div className="rf-meta">
            {pageCount > 1 ? `${page + 1}/${pageCount} · ` : ''}{Math.round(progressPercent())}%{chapterTitle ? ` — ${chapterTitle.slice(0, 28)}` : ''}
          </div>
        </footer>
      )}

      {/* sheets */}
      {sheet === 'toc' && (
        <TocSheet
          chapters={chapters}
          current={chapter}
          onPick={(idx) => jumpTo(idx)}
          book={book}
          onOpen={(chIdx, paraId) => jumpTo(chIdx, paraId)}
          onRemoveBookmark={async (id) => {
            await repo.removeBookmark(book.id, id)
            const updated = await repo.getBook(book.id)
            if (updated) setBook(updated)
          }}
          onRemoveHighlight={async (id) => {
            await repo.removeHighlight(book.id, id)
            const updated = await repo.getBook(book.id)
            if (updated) setBook(updated)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'settings' && (
        <SettingsSheet literataAvailable={literataOk} onClose={() => setSheet(null)} />
      )}
      {sheet === 'search' && (
        <SearchSheet
          chapters={chapters}
          onPick={(chIdx, paraId) => jumpTo(chIdx, paraId)}
          onClose={() => setSheet(null)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
      {settings.brightness < 1 && <div className="dimmer" style={{ opacity: 1 - settings.brightness }} />}
    </div>
  )

  function progressPercent(): number {
    const ch = chapters[chapter]
    if (!ch) return 0
    const idx = Math.min(currentAnchor().idx + 1, ch.paragraphs.length)
    return Math.min(100, ((ordinals.prefix[chapter] ?? 0) + idx) / ordinals.total * 100)
  }
}

/** Wrap highlight strings in colored <mark> at their first occurrence. */
function renderWithMarks(text: string, marks: { text: string; color: HighlightColor }[]): React.ReactNode {
  let segments: { text: string; color: HighlightColor | null }[] = [{ text, color: null }]
  for (const m of marks) {
    const next: typeof segments = []
    for (const seg of segments) {
      if (seg.color || !seg.text.includes(m.text)) { next.push(seg); continue }
      const i = seg.text.indexOf(m.text)
      next.push(
        { text: seg.text.slice(0, i), color: null },
        { text: m.text, color: m.color },
        { text: seg.text.slice(i + m.text.length), color: null },
      )
    }
    segments = next
  }
  return segments.map((s, i) =>
    s.color ? <mark key={i} className={`hl-${s.color}`}>{s.text}</mark> : <span key={i}>{s.text}</span>,
  )
}
