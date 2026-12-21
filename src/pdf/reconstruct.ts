import type { RawLine, ExtractedDoc } from './extract'
import type { Para, Chapter, ConversionQuality } from '../types'

/**
 * Turns raw extracted lines into structured, reflowable chapters:
 *   1. strip repeated headers/footers and page numbers
 *   2. classify headings (by size / bold / shape)
 *   3. reconstruct paragraphs across line & page boundaries
 *   4. group into chapters, measure quality
 */

export interface Reconstructed {
  chapters: Chapter[]
  quality: ConversionQuality
  wordCount: number
  droppedLineCount: number
}

// ---------- step 1: headers, footers, page numbers ----------

function normalizeForRepeat(t: string): string {
  return t
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
}

const PAGE_NUM_RE = /^[-–—\s]*(?:page\s*)?[#ivxlcdm]+\)?[-–—\s]*$/i

function isNoise(l: RawLine, repeating: Set<string>): boolean {
  const n = normalizeForRepeat(l.text)
  // page numbers & running heads in top/bottom 12% of the page
  if (l.vpos < 0.12 || l.vpos > 0.88) {
    if (PAGE_NUM_RE.test(l.text)) return true
    if (n.length <= 80 && repeating.has(n)) return true
  }
  return false
}

function findRepeatingLines(lines: RawLine[]): Set<string> {
  const pages = new Set(lines.map((l) => l.page))
  const minPages = Math.max(3, Math.floor(pages.size * 0.25))
  const counts = new Map<string, Set<number>>()
  for (const l of lines) {
    if (l.vpos < 0.12 || l.vpos > 0.88) {
      const n = normalizeForRepeat(l.text)
      if (!n || n.length > 80) continue
      if (!counts.has(n)) counts.set(n, new Set())
      counts.get(n)!.add(l.page)
    }
  }
  const out = new Set<string>()
  for (const [n, ps] of counts) {
    if (ps.size >= minPages && ps.size >= 3) out.add(n)
  }
  return out
}

// ---------- step 2: heading classification ----------

interface SizedLine extends RawLine {
  isHeading: boolean
  level: 1 | 2
}

function classifyHeadings(lines: RawLine[]): SizedLine[] {
  // body size = median of per-page dominant sizes weighted by text length
  const byLen = new Map<number, number>()
  for (const l of lines) byLen.set(l.size, (byLen.get(l.size) || 0) + l.text.length)
  const sizes = [...byLen.entries()].sort((a, b) => b[1] - a[1])
  const bodySize = sizes.length ? sizes[0][0] : 12

  const chapterRe = /^(chapter|section|part|kapitel)\s+([0-9ivxlv]+|[a-z]+)\b/i
  const numberedRe = /^\d{1,2}(\.\d)?[.)]?\s+[A-Z\u00C0-\u024F]/

  return lines.map((l) => {
    const t = l.text
    const big = l.size >= bodySize * 1.22
    const slightlyBig = l.size >= bodySize * 1.06
    const shortish = t.length <= 120
    const titleCaseOrCaps = t === t.toUpperCase() && /[A-Z]/.test(t) && t.length <= 90
    const looksLikeChapterLabel = chapterRe.test(t) || numberedRe.test(t)
    let isHeading = false
    let level: 1 | 2 = 2
    if (shortish && !/[.,;:]$/.test(t) && !/[.]$/.test(t)) {
      if (big) {
        isHeading = true
        level = l.size >= bodySize * 1.45 ? 1 : 2
      } else if ((l.bold && slightlyBig && t.length <= 90) || titleCaseOrCaps) {
        isHeading = true
        level = 2
      } else if (looksLikeChapterLabel && slightlyBig) {
        isHeading = true
        level = 1
      }
    }
    if (chapterRe.test(t) && l.size > bodySize) {
      isHeading = true
      level = 1
    }
    return { ...l, isHeading, level }
  })
}

// ---------- step 3: paragraph reconstruction ----------

const BULLET_RE = /^([-–—•▪◦*·]|\(?[a-z]\)|\d{1,2}[.)])\s+\S/

/** Reconstruct paragraphs from a flat, ordered list of sized lines. */
function buildParagraphs(lines: SizedLine[], pageWidth: number): Para[] {
  const paras: Para[] = []
  let nextId = 0

  let run: SizedLine[] = []

  const flush = () => {
    if (!run.length) return
    paras.push(...reconstructRun(run, pageWidth, () => `${nextId++}`))
    run = []
  }

  for (const l of lines) {
    if (l.isHeading) {
      flush()
      paras.push({ id: `${nextId++}`, kind: l.level === 1 ? 'h1' : 'h2', text: l.text, page: l.page })
    } else {
      run.push(l)
    }
  }
  flush()
  return paras
}

function reconstructRun(run: SizedLine[], pageWidth: number, nextId: () => string): Para[] {
  if (!run.length) return []
  // column width for "short last line" detection
  const xs0 = run.map((l) => l.x0)
  const xs1 = run.map((l) => l.x1)
  const colLeft = percentile(xs0, 10)
  const colRight = percentile(xs1, 90)
  const colWidth = Math.max(colRight - colLeft, pageWidth * 0.25)

  // modal gap between consecutive lines (line spacing)
  const gaps: number[] = []
  for (let i = 1; i < run.length; i++) {
    if (run[i].page === run[i - 1].page && run[i].col === run[i - 1].col) {
      const g = run[i].y - run[i - 1].y
      if (g > 0 && g < run[i - 1].size * 4) gaps.push(g)
    }
  }
  const modalGap = gaps.length ? median(gaps) : run[0].size * 1.3

  // modal first-line x (for indent detection)
  const starts = run.map((l) => l.x0)
  const modalStart = median(starts)

  const out: Para[] = []
  let cur: { text: string; page: number } | null = { text: run[0].text, page: run[0].page }

  const push = () => {
    if (cur && cur.text.trim()) out.push({ id: nextId(), kind: 'p', text: cur.text.trim(), page: cur.page })
    cur = null
  }

  for (let i = 1; i < run.length; i++) {
    const prev = run[i - 1]
    const line = run[i]
    const pageBreak = line.page !== prev.page || line.col !== prev.col
    const gap = pageBreak ? prev.size * 1.0 : line.y - prev.y // assume continuation across page breaks
    const sizeRatio = Math.max(prev.size, line.size) / Math.min(prev.size, line.size)

    let breakPara = false

    // first-line indent (also valid at the top of a new page — a continuation
    // line never starts indented)
    if (line.x0 > modalStart + line.size * 1.1) breakPara = true
    if (!pageBreak && gap > modalGap * 1.45) breakPara = true // vertical blank line
    if (sizeRatio > 1.15) breakPara = true // font size jump inside body
    if (BULLET_RE.test(line.text)) breakPara = true // list item
    if (!breakPara) {
      // short last line + sentence end + capital start → paragraph boundary.
      // Valid across page breaks: paragraphs often end on a short line and the
      // next page opens with a fresh sentence.
      const prevShort = prev.x1 < colLeft + colWidth * 0.62
      const nextCapital = /^[A-Z\u00C0-\u024F"'“(]/.test(line.text)
      const endsSentence = /[.!?…]["”')\]]?$/.test(prev.text.trim())
      if (prevShort && endsSentence && nextCapital) breakPara = true
    }

    if (breakPara) {
      push()
      cur = { text: line.text, page: line.page }
    } else if (/[\u00AD-]$/.test(cur!.text.trimEnd())) {
      // hyphenated wrap: soft-break hyphen, join word fragments directly
      cur!.text = cur!.text.trimEnd().replace(/[\u00AD-]$/, '') + line.text.trimStart()
    } else {
      cur!.text += ' ' + line.text
    }
  }
  push()

  // merge stray lowercase fragments that are clearly continuation debris
  for (let i = out.length - 1; i > 0; i--) {
    const p = out[i]
    if (p.text.length < 12 && /^[a-z]/.test(p.text)) {
      const prev = out[i - 1]
      if (!/[.!?…]["”')\]]?$/.test(prev.text)) {
        prev.text += ' ' + p.text
        out.splice(i, 1)
      }
    }
  }
  return out
}

// ---------- step 4: chapters & quality ----------

export function reconstruct(doc: ExtractedDoc): Reconstructed {
  const repeating = findRepeatingLines(doc.lines)
  const kept = doc.lines.filter((l) => !isNoise(l, repeating))
  const droppedLineCount = doc.lines.length - kept.length

  const sized = classifyHeadings(kept)
  const paras = buildParagraphs(sized, doc.pageWidth)

  const h1Count = paras.filter((p) => p.kind === 'h1').length
  const h2Count = paras.filter((p) => p.kind === 'h2').length
  const splitKind: Para['kind'] | null = h1Count >= 2 ? 'h1' : h2Count >= 2 ? 'h2' : null

  const chapters: Chapter[] = []

  if (splitKind) {
    for (const p of paras) {
      if (p.kind === splitKind || !chapters.length) {
        chapters.push({
          index: chapters.length,
          title: p.kind === splitKind ? p.text.slice(0, 120) : 'Chapter 1',
          paragraphs: [],
        })
      }
      // the heading itself renders at the top of its chapter
      chapters[chapters.length - 1].paragraphs.push(p)
    }
  } else {
    // no headings at all — chunk by word count into pseudo-chapters
    const WORDS_PER_CHAPTER = 3800
    let words = 0
    let n = 1
    chapters.push({ index: 0, title: 'Chapter 1', paragraphs: [] })
    for (const p of paras) {
      if (words > WORDS_PER_CHAPTER && p.kind === 'p') {
        words = 0
        n++
        chapters.push({ index: n - 1, title: `Chapter ${n}`, paragraphs: [] })
      }
      chapters[chapters.length - 1].paragraphs.push(p)
      words += p.text.split(/\s+/).length
    }
  }

  // drop empty chapters and reindex
  const finalChapters = chapters
    .filter((c) => c.paragraphs.length > 0)
    .map((c, i) => ({ ...c, index: i }))

  const wordCount = finalChapters.reduce((n, c) => n + c.paragraphs.reduce((m, p) => m + p.text.split(/\s+/).length, 0), 0)
  const charsPerPage = doc.pageCount > 0 ? finalChapters.reduce((n, c) => n + c.paragraphs.reduce((m, p) => m + p.text.length, 0), 0) / doc.pageCount : 0

  let quality: ConversionQuality = 'good'
  if (wordCount < 60 || charsPerPage < 350) quality = 'poor'
  else {
    const paraLens = finalChapters
      .flatMap((c) => c.paragraphs)
      .filter((p) => p.kind === 'p')
      .map((p) => p.text.length)
      .sort((a, b) => a - b)
    const med = median(paraLens)
    if (med > 3200 || charsPerPage < 700) quality = 'fair'
  }

  return { chapters: finalChapters, quality, wordCount, droppedLineCount }
}

// ---------- stats helpers ----------

function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const idx = Math.min(s.length - 1, Math.floor((p / 100) * s.length))
  return s[idx]
}
