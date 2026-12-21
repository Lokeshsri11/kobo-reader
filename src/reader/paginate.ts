/**
 * Column-based pagination engine.
 *
 * The reading flow is laid out with CSS multi-columns whose width equals the
 * visible page and whose height equals the viewport height. Pages are simply
 * columns; navigation translates the flow horizontally. Page counts are
 * derived from the real rendered content (scrollWidth), never guessed.
 */

export interface PageMetrics {
  pageW: number
  gap: number
  pageCount: number
}

export function measurePages(flow: HTMLElement): PageMetrics {
  const pageW = flow.clientWidth
  const gap = parseFloat(getComputedStyle(flow).columnGap) || 0
  const total = flow.scrollWidth
  const pageCount = Math.max(1, Math.round((total + gap) / (pageW + gap)))
  return { pageW, gap, pageCount }
}

/** Which column (page) does this block element start in? */
export function columnIndexOf(el: HTMLElement, m: PageMetrics): number {
  return Math.max(0, Math.floor((el.offsetLeft + m.gap / 2 + 1) / (m.pageW + m.gap)))
}

export function xForPage(page: number, m: PageMetrics): number {
  return -(page * (m.pageW + m.gap))
}

/** Find the page containing an element with the given paragraph id. */
export function pageForParaId(flow: HTMLElement, paraId: string, m: PageMetrics): number | null {
  const el = flow.querySelector<HTMLElement>(`[data-pid="${CSS.escape(paraId)}"]`)
  if (!el) return null
  return columnIndexOf(el, m)
}

/** Paragraph anchor visible on the given page (the last block starting on/before it). */
export function paraIdForPage(flow: HTMLElement, page: number, m: PageMetrics): string | null {
  const blocks = flow.querySelectorAll<HTMLElement>('[data-pid]')
  let best: string | null = null
  for (const b of blocks) {
    if (columnIndexOf(b, m) <= page) best = b.dataset.pid ?? best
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
  // binary search: smallest offset whose column >= page
  let lo = 0
  let hi = total - 1
  let best: number | null = null
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    const col = columnOfOffset(el, mid, m)
    if (col === null) { lo = mid + 1; continue }
    if (col >= page) { best = mid; hi = mid - 1 } else { lo = mid + 1 }
  }
  if (best === null) return null
  return columnOfOffset(el, best, m) === page ? best : null
}

/** Which page shows the character at `offset`? */
export function pageOfChar(el: HTMLElement, offset: number, m: PageMetrics): number | null {
  return columnOfOffset(el, offset, m)
}
