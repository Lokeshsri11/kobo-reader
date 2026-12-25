import { useEffect, useRef, useState } from 'react'
import { pdfjsLib, STANDARD_FONTS_URL } from '../pdf/extract'
import { DARK_THEMES, useSettings } from '../state/settings'
import { IconChevronLeft, IconChevronRight } from './Icons'

interface PdfViewProps {
  blob: Blob
  initialPage: number
  onNavigate: (page: number) => void
}

/**
 * Original PDF mode: faithful rendering with zoom/pan. Kept deliberately
 * simple — this is the fallback when reflow quality is poor.
 */
export function PdfView({ blob, initialPage, onNavigate }: PdfViewProps) {
  const [settings] = useSettings()
  const darkInvert = settings.invertPdf && DARK_THEMES.includes(settings.theme)
  const taskRef = useRef<ReturnType<typeof pdfjsLib.getDocument> | null>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const docRef = useRef<any>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [page, setPage] = useState(initialPage)
  const [total, setTotal] = useState(0)
  const [scale, setScale] = useState(1)
  const [rendering, setRendering] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const buf = await blob.arrayBuffer()
      const task = pdfjsLib.getDocument({ data: new Uint8Array(buf), standardFontDataUrl: STANDARD_FONTS_URL })
      taskRef.current = task
      const doc = await task.promise
      if (cancelled) {
        task.destroy()
        return
      }
      docRef.current = doc
      setTotal(doc.numPages)
      setPage(Math.min(Math.max(1, initialPage), doc.numPages))
    })()
    return () => {
      cancelled = true
      taskRef.current?.destroy()
      taskRef.current = null
      docRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blob])

  useEffect(() => {
    const doc = docRef.current
    const canvas = canvasRef.current
    if (!doc || !canvas || page < 1 || page > total) return
    let cancelled = false
    setRendering(true)
    ;(async () => {
      const p = await doc.getPage(page)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const vp = p.getViewport({ scale: scale * dpr })
      canvas.width = Math.floor(vp.width)
      canvas.height = Math.floor(vp.height)
      canvas.style.width = `${Math.floor(vp.width / dpr)}px`
      canvas.style.height = `${Math.floor(vp.height / dpr)}px`
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await p.render({ canvasContext: ctx, viewport: vp } as never).promise
      if (!cancelled) setRendering(false)
    })()
    return () => { cancelled = true }
  }, [page, scale, total])

  const go = (p: number) => {
    const next = Math.min(Math.max(1, p), Math.max(1, total))
    setPage(next)
    onNavigate(next)
  }

  return (
    <div className="pdf-view">
      <div className="pdf-scroll">
        {total === 0 && <div className="reader-loading">Opening PDF…</div>}
        <canvas ref={canvasRef} className={darkInvert ? 'pdf-invert' : undefined} style={{ opacity: rendering ? 0.55 : 1, transition: 'opacity .15s' }} />
      </div>
      <div className="pdf-bar">
        <button className="icon-btn" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <IconChevronLeft size={19} />
        </button>
        <input
          className="rv-slider"
          type="range"
          min={1}
          max={Math.max(1, total)}
          value={page}
          onChange={(e) => go(parseInt(e.target.value, 10))}
        />
        <span className="pf-page">{page} / {total || '–'}</span>
        <button className="icon-btn" onClick={() => go(page + 1)} disabled={total === 0 || page >= total} aria-label="Next page">
          <IconChevronRight size={19} />
        </button>
        <button className="icon-btn" onClick={() => setScale((s) => Math.max(0.6, +(s - 0.25).toFixed(2)))} aria-label="Zoom out">−</button>
        <button className="icon-btn" onClick={() => setScale((s) => Math.min(4, +(s + 0.25).toFixed(2)))} aria-label="Zoom in">+</button>
      </div>
    </div>
  )
}
