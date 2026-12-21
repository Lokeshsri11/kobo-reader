import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

/** Standard font metrics (Helvetica etc.), served from our origin for offline use. */
export const STANDARD_FONTS_URL = `${import.meta.env.BASE_URL}standard_fonts/`

/** Raw line of text with layout information from the PDF. */
export interface RawLine {
  text: string
  page: number // 1-based
  x0: number
  x1: number
  y: number // baseline y from TOP of page (higher = closer to top)
  size: number // dominant font size (pt)
  bold: boolean
  /** 0 = left column, 1 = right column (2-column docs), else always 0 */
  col: number
  /** 0..1 vertical position on the page (0 = top) */
  vpos: number
}

export interface ExtractedDoc {
  lines: RawLine[]
  pageCount: number
  pageWidth: number
  pageHeight: number
  title: string | null
  author: string | null
  outline: { title: string; page: number }[] | null
}

interface Item {
  str: string
  x: number
  y: number // baseline from top
  w: number
  size: number
  bold: boolean
}

/** Extract layout-aware lines from every page. */
export async function extractPdf(
  data: Uint8Array,
  onProgress?: (page: number, total: number) => void,
): Promise<ExtractedDoc> {
  const doc = await pdfjsLib.getDocument({ data: data.slice(0), standardFontDataUrl: STANDARD_FONTS_URL }).promise
  const pageCount = doc.numPages

  const meta = await doc.getMetadata().catch(() => null)
  const info = (meta?.info ?? {}) as { Title?: string; Author?: string }

  const outlineRaw = await doc.getOutline().catch(() => null)
  const outline = outlineRaw?.length ? await flattenOutline(doc, outlineRaw) : null

  const allLines: RawLine[] = []
  let pageWidth = 0
  let pageHeight = 0

  for (let p = 1; p <= pageCount; p++) {
    onProgress?.(p, pageCount)
    const page = await doc.getPage(p)
    const vp = page.getViewport({ scale: 1 })
    if (p === 1) {
      pageWidth = vp.width
      pageHeight = vp.height
    }
    const tc = await page.getTextContent()
    const items: Item[] = []

    for (const raw of tc.items) {
      if (!('str' in raw)) continue
      const it = raw as { str: string; transform: number[]; width: number; height: number; fontName: string }
      if (!it.str.trim()) continue
      const t = it.transform
      const size = Math.hypot(t[2], t[3]) || it.height || 12
      const styles = (tc.styles as Record<string, { fontFamily?: string }>)?.[it.fontName]
      const fam = styles?.fontFamily ?? ''
      items.push({
        str: it.str,
        x: t[4],
        y: vp.height - t[5], // convert to top-origin
        w: it.width,
        size,
        bold: /bold|black|heavy|semibold/i.test(fam),
      })
    }

    const pageLines = groupIntoLines(items)
    for (const l of pageLines) {
      const vpos = l.y / vp.height
      allLines.push({
        text: l.text,
        page: p,
        x0: l.x0,
        x1: l.x1,
        y: l.y,
        size: l.size,
        bold: l.bold,
        col: 0,
        vpos,
      })
    }
    page.cleanup()
  }

  const withCols = assignColumns(allLines, pageWidth)
  return { lines: withCols, pageCount, pageWidth, pageHeight, title: info.Title || null, author: info.Author || null, outline }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function flattenOutline(
  doc: any,
  outline: { title: string; dest?: unknown; items?: unknown[] }[],
): Promise<{ title: string; page: number }[]> {
  const out: { title: string; page: number }[] = []
  for (const node of outline) {
    if (!node.title) continue
    let pageNum = 0
    try {
      let dest: unknown = node.dest
      if (typeof dest === 'string') dest = await doc.getDestination(dest)
      if (Array.isArray(dest) && dest[0]) {
        const idx = await doc.getPageIndex(dest[0])
        if (typeof idx === 'number') pageNum = idx + 1
      }
    } catch {
      /* outline page resolution is best-effort */
    }
    out.push({ title: String(node.title), page: pageNum })
  }
  return out
}

/** Cluster text items into visual lines by baseline y. */
function groupIntoLines(items: Item[]): { text: string; x0: number; x1: number; y: number; size: number; bold: boolean }[] {
  if (!items.length) return []
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: { items: Item[]; y: number }[] = []
  let current: { items: Item[]; y: number } = { items: [sorted[0]], y: sorted[0].y }

  for (let i = 1; i < sorted.length; i++) {
    const it = sorted[i]
    const tol = Math.max(1.5, current.items[0].size * 0.4)
    if (Math.abs(it.y - current.y) <= tol) {
      current.items.push(it)
      // keep the line's representative baseline as the first item's
    } else {
      lines.push(current)
      current = { items: [it], y: it.y }
    }
  }
  lines.push(current)

  return lines.map((l) => {
    const its = [...l.items].sort((a, b) => a.x - b.x)
    let text = ''
    let prevEnd = -Infinity
    for (const it of its) {
      if (text) {
        const gap = it.x - prevEnd
        if (gap > it.size * 0.25) text += ' '
      }
      text += it.str
      prevEnd = it.x + it.w
    }
    text = text.replace(/\s+/g, ' ').trim()
    const size = its.reduce((m, i) => (i.size > m ? i.size : m), 0)
    const bold = its.filter((i) => i.bold).reduce((n, i) => n + i.str.length, 0) > text.length / 2
    return {
      text,
      x0: its[0].x,
      x1: prevEnd,
      y: l.y,
      size,
      bold,
    }
  }).filter((l) => l.text.length > 0)
}

/**
 * Detect 2-column layouts: a line belongs to the right column only if it
 * starts beyond 55% of the page width AND no lines cross the middle band.
 * Conservative — never applied unless the page really looks two-columned.
 */
function assignColumns(lines: RawLine[], pageWidth: number): RawLine[] {
  if (!pageWidth || lines.length < 12) return lines
  const midL = pageWidth * 0.45
  const midR = pageWidth * 0.55
  const pages = new Map<number, RawLine[]>()
  for (const l of lines) {
    if (!pages.has(l.page)) pages.set(l.page, [])
    pages.get(l.page)!.push(l)
  }
  const colByPage = new Map<number, boolean>()
  for (const [page, pls] of pages) {
    if (pls.length < 8) {
      colByPage.set(page, false)
      continue
    }
    const crossing = pls.filter((l) => l.x0 < midL && l.x1 > midR).length
    const right = pls.filter((l) => l.x0 > midR).length
    const left = pls.filter((l) => l.x1 < midL).length
    // two columns when most lines sit clearly on one side and few cross
    colByPage.set(page, crossing <= pls.length * 0.08 && right >= 3 && left >= 3)
  }
  const votes = [...colByPage.values()]
  const yes = votes.filter(Boolean).length
  const isTwoCol = votes.length >= 4 && yes / votes.length >= 0.6
  if (!isTwoCol) return lines.map((l) => ({ ...l, col: 0 }))

  const out: RawLine[] = []
  const sortedPages = [...pages.entries()].sort((a, b) => a[0] - b[0])
  for (const [, pls] of sortedPages) {
    const left = pls.filter((l) => l.x0 < midL).sort((a, b) => a.y - b.y)
    const right = pls.filter((l) => l.x0 > midL).sort((a, b) => a.y - b.y)
    for (const l of left) out.push({ ...l, col: 0 })
    for (const l of right) out.push({ ...l, col: 1 })
  }
  return out
}

export { pdfjsLib }
