/** Download helpers for Discover: prefer EPUB, resolve lazy URLs, track progress. */
import type { DiscoverBook, DiscoverFormat } from './types'
import { resolveArchiveFile } from './sources'
import { viaProxy } from './proxy'

/** EPUB is always preferred over PDF when both are available. */
export function pickFormat(book: DiscoverBook): DiscoverFormat | null {
  return book.formats.find((f) => f.kind === 'epub') ?? book.formats.find((f) => f.kind === 'pdf') ?? null
}

export async function resolveFormatUrl(format: DiscoverFormat): Promise<string> {
  if (format.url.startsWith('ia:')) {
    const resolved = await resolveArchiveFile(format.url.slice(3), format.kind)
    if (!resolved) throw new Error('No downloadable file found for this book.')
    return resolved
  }
  return format.url
}

/** Download a book file with progress callbacks (pct 0-100, or -1 when length is unknown). */
export async function downloadBook(
  url: string,
  onProgress: (pct: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const res = await fetch(viaProxy(url), { signal })
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`)
  const total = Number(res.headers.get('content-length') ?? 0)
  if (!res.body || !total) {
    onProgress(-1)
    return res.blob()
  }
  const reader = res.body.getReader()
  const chunks: BlobPart[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.length
    onProgress(Math.min(99, Math.round((received / total) * 100)))
  }
  return new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') ?? undefined })
}

export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'book'
  )
}

/** Fetch a remote cover and downscale it to the small JPEG dataURL the library stores. */
export async function fetchCoverDataUrl(coverUrl: string): Promise<string | null> {
  try {
    const blob = await (await fetch(coverUrl)).blob()
    if (!blob.type.startsWith('image/')) return null
    return await new Promise((resolve) => {
      const img = new Image()
      const url = URL.createObjectURL(blob)
      img.onload = () => {
        const scale = Math.min(1, 480 / img.height)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
        URL.revokeObjectURL(url)
        resolve(canvas.toDataURL('image/jpeg', 0.72))
      }
      img.onerror = () => {
        URL.revokeObjectURL(url)
        resolve(null)
      }
      img.src = url
    })
  } catch {
    return null
  }
}
