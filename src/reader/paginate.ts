/**
 * Column-based pagination engine.
 *
 * The reading flow is laid out with CSS multi-columns whose width equals the
 * visible page and whose height equals the viewport height. Pages are simply
 * columns; navigation translates the flow horizontally. Page counts are
 * derived from the real rendered content (scrollWidth), never guessed.
 *
 * In landscape (viewport wider than tall) each page turn shows a TWO-PAGE
 * spread — like a real e-reader. A "page" is then one spread = 2 columns.
 */

export interface PageMetrics {
  /** width of one text column */
  pageW: number
  /** gap between columns (equals 2 × horizontal margin) */
  gap: number
  /** number of pages (spreads in landscape, single pages in portrait) */
  pageCount: number
  /** columns shown per page turn: 2 in landscape, 1 in portrait */
  perPage: 1 | 2
}

export function measurePages(flow: HTMLElement): PageMetrics {
  const cw = flow.clientWidth
  const ch = flow.clientHeight
  const gap = parseFloat(getComputedStyle(flow).columnGap) || 0
  const spread = cw > ch * 1.15 && cw > 560

  let colW: number
  if (spread) {
    // two columns must exactly fill the width: 2·colW + gap = cw
    colW = (cw - gap) / 2
    flow.style.columnWidth = `${colW}px`
    void flow.offsetWidth // force reflow before measuring
  } else {
    colW = cw
    flow.style.columnWidth = `${cw}px`
    void flow.offsetWidth
  }

  const total = flow.scrollWidth
  const cols = Math.max(1, Math.round((total + gap) / (colW + gap)))
  const perPage: 1 | 2 = spread ? 2 : 1
  const pageCount = Math.max(1, Math.ceil(cols / perPage))
  return { pageW: colW, gap, pageCount, perPage }
}

/** Which text column does this block element start in? */
export function columnIndexOf(el: HTMLElement, m: PageMetrics): number {
  return Math.max(0, Math.floor((el.offsetLeft + m.gap / 2 + 1) / (m.pageW + m.gap)))
}

/** Last column shown on the given page (a landscape spread shows two). */
function endCol(page: number, m: PageMetrics): number {
  return page * m.perPage + m.perPage - 1
}

export function xForPage(page: number, m: PageMetrics): number {
  return -(page * m.perPage * (m.pageW + m.gap))
}

/** Find the page (spread) containing an element with the given paragraph id. */
export function pageForParaId(flow: HTMLElement, paraId: string, m: PageMetrics): number | null {
  const el = flow.querySelector<HTMLElement>(`[data-pid="${CSS.escape(paraId)}"]`)
  if (!el) return null
  return Math.floor(columnIndexOf(el, m) / m.perPage)
}

/** Paragraph anchor visible on the given page (the last block starting on/before it). */
export function paraIdForPage(flow: HTMLElement, page: number, m: PageMetrics): string | null {
  const blocks = flow.querySelectorAll<HTMLElement>('[data-pid]')
  let best: string | null = null
  for (const b of blocks) {
    if (columnIndexOf(b, m) <= endCol(page, m)) best = b.dataset.pid ?? best
    else break
  }
  return best ?? blocks[0]?.dataset.pid ?? null
}

// ---------- character-level anchoring ----------
// A paragraph can span several pages. To remember "page 56" precisely we also
// store the character offset of the first character visible on that page, and
// re-derive the page from it when typography changes.

interface TextSeg { node: Text; start: number }

function collectTextNodes(el: Element): TextSeg[] {
  const segs: TextSeg[] = []
  let start = 0
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let n = walker.nextNode() as Text | null
  while (n) {
    segs.push({ node: n, start })
    start += n.data.length
    n = walker.nextNode() as Text | null
  }
  return segs
}

/** Untranslated column index of the character at `offset` inside this block. */
function columnOfOffset(el: Element, offset: number, m: PageMetrics): number | null {
  const segs = collectTextNodes(el)
  if (!segs.length) return null
  const total = segs[segs.length - 1].start + segs[segs.length - 1].node.data.length
  if (offset >= total) return null

  let seg = segs[0]
  for (const s of segs) {
    if (offset < s.start + s.node.data.length) { seg = s; break }
  }
  const local = Math.max(0, offset - seg.start)
  const range = document.createRange()
  try {
    range.setStart(seg.node, local)
    range.setEnd(seg.node, Math.min(seg.node.data.length, local + 1))
  } catch {
    return null
  }
  let rect = range.getBoundingClientRect()
  if ((!rect || rect.width === 0) && local > 0) {
    // whitespace at a line end has no own rect — anchor to the previous char
    try {
      range.setStart(seg.node, local - 1)
      range.setEnd(seg.node, local)
      rect = range.getBoundingClientRect()
    } catch {
      return null
    }
  }
  if (!rect || (rect.width === 0 && rect.height === 0)) return null
  const blockRect = el.getBoundingClientRect()
  const x = rect.left - blockRect.left + (el as HTMLElement).offsetLeft
  return Math.max(0, Math.floor((x + m.gap / 2) / (m.pageW + m.gap)))
}

/**
 * Character offset of the first character of this block visible on `page`.
 * Returns null when the block has no content on that page.
 */
export function firstCharOnPage(el: HTMLElement, page: number, m: PageMetrics): number | null {
  const total = collectTextNodes(el).reduce((n, s) => n + s.node.data.length, 0)
  if (total === 0) return null
  const startCol = page * m.perPage
  const lastCol = endCol(page, m)
  // binary search: smallest offset whose column >= startCol
  let lo = 0
  let hi = total - 1
  let best: number | null = null
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    const col = columnOfOffset(el, mid, m)
    if (col === null) { lo = mid + 1; continue }
    if (col >= startCol) { best = mid; hi = mid - 1 } else { lo = mid + 1 }
  }
  if (best === null) return null
  const col = columnOfOffset(el, best, m)
  return col !== null && col >= startCol && col <= lastCol ? best : null
}

/** Which page (spread) shows the character at `offset`? */
export function pageOfChar(el: HTMLElement, offset: number, m: PageMetrics): number | null {
  const col = columnOfOffset(el, offset, m)
  return col === null ? null : Math.floor(col / m.perPage)
}
