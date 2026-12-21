import { extractPdf, STANDARD_FONTS_URL } from './extract'
import { reconstruct } from './reconstruct'
import { db } from '../db/db'
import type { Book } from '../types'
import { uid } from '../utils/id'

export interface ImportProgress {
  stage: 'reading' | 'extracting' | 'reconstructing' | 'cover' | 'done'
  page: number
  total: number
}

export interface ImportResult {
  book: Book
  qualityWarning: string | null
}

const TITLE_FROM_FILE_RE = /^[A-Z0-9]/ /** helper only */

function titleFromFilename(name: string): string {
  return name
    .replace(/\.pdf$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s*-\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Render page 1 (or the first page with meaningful text) as a small cover. */
async function renderCover(data: Uint8Array): Promise<string | null> {
  try {
    const pdfjs = await import('pdfjs-dist')
    const doc = await pdfjs.getDocument({ data: data.slice(0), standardFontDataUrl: STANDARD_FONTS_URL }).promise
    const page = await doc.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const targetH = 480
    const scale = targetH / base.height
    const vp = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(vp.width)
    canvas.height = Math.ceil(vp.height)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: ctx, viewport: vp } as never).promise
    return canvas.toDataURL('image/jpeg', 0.72)
  } catch {
    return null
  }
}

/** Full import pipeline: validate → extract → reconstruct → store. */
export async function importPdfFile(
  file: File,
  onProgress?: (p: ImportProgress) => void,
): Promise<ImportResult> {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    throw new Error('This does not look like a PDF file.')
  }

  onProgress?.({ stage: 'reading', page: 0, total: 1 })
  const bytes = new Uint8Array(await file.arrayBuffer())

  onProgress?.({ stage: 'extracting', page: 0, total: 0 })
  const doc = await extractPdf(bytes, (page, total) => {
    onProgress?.({ stage: 'extracting', page, total })
  })

  onProgress?.({ stage: 'reconstructing', page: 0, total: 1 })
  const rec = await reconstruct(doc)

  onProgress?.({ stage: 'cover', page: 0, total: 1 })
  const cover = await renderCover(bytes)

  const id = uid()
  const title = (doc.title && doc.title.trim().length > 2 ? doc.title : titleFromFilename(file.name)) || 'Untitled'
  const author = doc.author?.trim() || null

  let qualityWarning: string | null = null
  if (rec.quality === 'poor') {
    qualityWarning =
      'Very little selectable text was found. This PDF is probably scanned or image-based, so reflow will be poor — use Original PDF mode for this book.'
  } else if (rec.quality === 'fair') {
    qualityWarning =
      'Text was extracted, but the layout is complex (tables, formulas or multi-column text). Some paragraphs may look odd — you can switch to the Original PDF anytime.'
  }

  const book: Book = {
    id,
    title,
    author,
    format: 'pdf',
    cover,
    addedAt: Date.now(),
    lastOpenedAt: Date.now(),
    progress: null,
    bookmarks: [],
    highlights: [],
    totalChapters: rec.chapters.length,
    wordCount: rec.wordCount,
    quality: rec.quality,
    originalSize: file.size,
    pageCount: doc.pageCount,
    notes: qualityWarning ?? undefined,
  }

  await db.transaction('rw', db.books, db.files, db.chapters, async () => {
    await db.books.put(book)
    await db.files.put({ bookId: id, blob: new Blob([bytes], { type: 'application/pdf' }), mime: 'application/pdf', name: file.name })
    for (const ch of rec.chapters) {
      await db.chapters.put({ ...ch, bookId: id } as never)
    }
  })

  onProgress?.({ stage: 'done', page: 1, total: 1 })
  void TITLE_FROM_FILE_RE
  return { book, qualityWarning }
}
