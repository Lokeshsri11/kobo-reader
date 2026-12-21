import JSZip from 'jszip'
import { db } from '../db/db'
import type { Book, Chapter, Para } from '../types'
import { uid } from '../utils/id'

/**
 * Minimal, honest EPUB pipeline: unzip → container.xml → OPF → spine →
 * XHTML files → paragraphs. This imports real EPUBs into the same
 * chapter/paragraph schema the reader uses. EPUB files are kept in the
 * files table for future full-render support.
 */

export interface EpubMeta {
  title: string
  author: string | null
  cover: string | null
}

interface SpineItem {
  idref: string
  path: string
  title: string
}

const txt = (el: Element | null | undefined): string => (el?.textContent || '').trim()

export async function importEpubFile(
  file: File,
  onProgress?: (p: { stage: string; page: number; total: number }) => void,
): Promise<{ book: Book }> {
  if (!/\.epub$/i.test(file.name)) throw new Error('This does not look like an EPUB file.')

  onProgress?.({ stage: 'reading', page: 0, total: 1 })
  const zip = await JSZip.loadAsync(file)

  // 1. locate OPF via container.xml
  const containerFile = zip.file('META-INF/container.xml')
  if (!containerFile) throw new Error('Invalid EPUB: missing container.xml')
  const containerXml = await containerFile.async('text')
  const containerDoc = new DOMParser().parseFromString(containerXml, 'application/xml')
  const opfPath = containerDoc.querySelector('rootfile')?.getAttribute('full-path')
  if (!opfPath) throw new Error('Invalid EPUB: no rootfile')

  // 2. parse OPF
  const opfXml = await zip.file(opfPath)!.async('text')
  const opf = new DOMParser().parseFromString(opfXml, 'application/xml')
  const baseDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''

  const metaTitle = txt(opf.querySelector('metadata > *|title, metadata > dc\\:title')) || titleFromFilename(file.name)
  const metaAuthor = txt(opf.querySelector('metadata > *|creator, metadata > dc\\:creator')) || null

  // manifest items
  const items = new Map<string, { href: string; mediaType: string; properties: string }>()
  opf.querySelectorAll('manifest > item').forEach((it) => {
    const id = it.getAttribute('id')
    if (id) {
      items.set(id, {
        href: it.getAttribute('href') || '',
        mediaType: it.getAttribute('media-type') || '',
        properties: it.getAttribute('properties') || '',
      })
    }
  })

  // spine order
  const spine: SpineItem[] = []
  opf.querySelectorAll('spine > itemref').forEach((ref) => {
    const idref = ref.getAttribute('idref')
    if (idref && items.has(idref)) {
      spine.push({ idref, path: baseDir + items.get(idref)!.href, title: '' })
    }
  })

  // 3. cover image
  let cover: string | null = null
  const coverItem = [...items.entries()].find(([, v]) => v.properties.includes('cover-image'))
    || [...items.entries()].find(([k]) => k.toLowerCase().includes('cover'))
  if (coverItem) {
    const f = zip.file(baseDir + coverItem[1].href) || zip.file(coverItem[1].href)
    if (f) {
      const blob = await f.async('blob')
      cover = await blobToScaledDataUrl(blob, 480)
    }
  }

  // 4. extract text from spine documents (skip nav/toc files)
  const chapters: Chapter[] = []
  let paraOrdinal = 0
  for (let i = 0; i < spine.length; i++) {
    onProgress?.({ stage: 'extracting', page: i + 1, total: spine.length })
    const item = items.get(spine[i].idref)!
    const isXhtml = item.mediaType.includes('html') || /\.x?html$/i.test(item.href)
    if (!isXhtml) continue
    const f = zip.file(spine[i].path)
    if (!f) continue
    const html = await f.async('text')
    const dom = new DOMParser().parseFromString(html, 'application/xml')
    if (dom.querySelector('parsererror')) continue
    const body = dom.querySelector('body')
    if (!body) continue

    const paras: Para[] = []
    let headingText = ''
    for (const el of body.children) {
      const tag = el.tagName.toLowerCase().replace(/^.*:/, '')
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (!text) continue
      if (/^h[1-6]$/.test(tag)) {
        headingText = text
        paras.push({ id: `${paraOrdinal++}`, kind: tag === 'h1' ? 'h1' : 'h2', text, page: i + 1 })
      } else if (/^(p|div|li|blockquote|figcaption)$/.test(tag)) {
        paras.push({ id: `${paraOrdinal++}`, kind: 'p', text, page: i + 1 })
      } else if (text.length > 40) {
        paras.push({ id: `${paraOrdinal++}`, kind: 'p', text, page: i + 1 })
      }
    }
    if (!paras.length) continue
    chapters.push({ index: chapters.length, title: headingText || spineTitle(metaTitle, chapters.length), paragraphs: paras })
  }

  if (!chapters.length) throw new Error('No readable content found in this EPUB.')

  const wordCount = chapters.reduce((n, c) => n + c.paragraphs.reduce((m, p) => m + p.text.split(/\s+/).length, 0), 0)
  const bytes = new Uint8Array(await file.arrayBuffer())

  const book: Book = {
    id: uid(),
    title: metaTitle,
    author: metaAuthor,
    format: 'epub',
    cover,
    addedAt: Date.now(),
    lastOpenedAt: Date.now(),
    progress: null,
    bookmarks: [],
    highlights: [],
    totalChapters: chapters.length,
    wordCount,
    quality: 'good',
    originalSize: file.size,
    pageCount: 0,
  }

  await db.transaction('rw', db.books, db.files, db.chapters, async () => {
    await db.books.put(book)
    await db.files.put({ bookId: book.id, blob: new Blob([bytes], { type: 'application/epub+zip' }), mime: 'application/epub+zip', name: file.name })
    for (const ch of chapters) {
      await db.chapters.put({ ...ch, bookId: book.id } as never)
    }
  })

  onProgress?.({ stage: 'done', page: 1, total: 1 })
  return { book }
}

function spineTitle(metaTitle: string, n: number): string {
  return metaTitle && n === 0 ? metaTitle : `Section ${n + 1}`
}

function titleFromFilename(name: string): string {
  return name.replace(/\.epub$/i, '').replace(/[_]+/g, ' ').trim()
}

async function blobToScaledDataUrl(blob: Blob, targetH: number): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image()
    const url = URL.createObjectURL(blob)
    img.onload = () => {
      const scale = Math.min(1, targetH / img.height)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.width * scale))
      canvas.height = Math.max(1, Math.round(img.height * scale))
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.72))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    img.src = url
  })
}
