import { db, type StoredFile } from './db'
import type { Book, BookBackup, Bookmark, Chapter, Highlight, ReadingPosition } from '../types'

/** All persistence access lives here — components never touch Dexie directly. */

export async function listBooks(): Promise<Book[]> {
  const books = await db.books.toArray()
  return books.sort((a, b) => (b.lastOpenedAt || b.addedAt) - (a.lastOpenedAt || a.addedAt))
}

export async function getBook(id: string): Promise<Book | undefined> {
  return db.books.get(id)
}

export async function getFile(bookId: string): Promise<StoredFile | undefined> {
  return db.files.get(bookId)
}

export async function getChapters(bookId: string): Promise<Chapter[]> {
  const rows = await db.chapters.where('[bookId+index]').between([bookId, 0], [bookId, Infinity]).toArray()
  return rows.sort((a, b) => a.index - b.index)
}

export async function putBook(book: Book): Promise<void> {
  await db.books.put(book)
}

export async function saveProgress(bookId: string, pos: ReadingPosition): Promise<void> {
  await db.books.update(bookId, { progress: pos, lastOpenedAt: Date.now() })
}

export async function saveLastOpened(bookId: string): Promise<void> {
  await db.books.update(bookId, { lastOpenedAt: Date.now() })
}

/** Accumulate reading time (flushed in ~30 s chunks by the reader). */
export async function addReadTime(bookId: string, ms: number): Promise<void> {
  if (ms <= 0) return
  await db.books.where('id').equals(bookId).modify((b: Book) => {
    b.totalReadMs = (b.totalReadMs ?? 0) + ms
  })
}

export async function addBookmark(bookId: string, bookmark: Bookmark): Promise<void> {
  await db.books.where('id').equals(bookId).modify((b: Book) => {
    b.bookmarks = [...(b.bookmarks || []), bookmark]
  })
}

export async function removeBookmark(bookId: string, bookmarkId: string): Promise<void> {
  await db.books.where('id').equals(bookId).modify((b: Book) => {
    b.bookmarks = (b.bookmarks || []).filter((x) => x.id !== bookmarkId)
  })
}

export async function addHighlight(bookId: string, hl: Highlight): Promise<void> {
  await db.books.where('id').equals(bookId).modify((b: Book) => {
    b.highlights = [...(b.highlights || []), hl]
  })
}

export async function removeHighlight(bookId: string, highlightId: string): Promise<void> {
  await db.books.where('id').equals(bookId).modify((b: Book) => {
    b.highlights = (b.highlights || []).filter((x) => x.id !== highlightId)
  })
}

export async function renameBook(bookId: string, title: string, author: string | null): Promise<void> {
  await db.books.update(bookId, { title: title.trim() || 'Untitled', author })
}

export async function deleteBook(bookId: string): Promise<void> {
  await db.transaction('rw', db.books, db.files, db.chapters, async () => {
    await db.books.delete(bookId)
    await db.files.delete(bookId)
    await db.chapters.where('bookId').equals(bookId).delete()
  })
}

export async function importBackup(backup: BookBackup): Promise<void> {
  await db.transaction('rw', db.books, db.files, db.chapters, async () => {
    await db.books.put(backup.book)
    await db.chapters.where('bookId').equals(backup.book.id).delete()
    for (const ch of backup.chapters) await db.chapters.put(ch)
    if (backup.fileBase64) {
      const bytes = base64ToBytes(backup.fileBase64)
      await db.files.put({
        bookId: backup.book.id,
        blob: new Blob([bytes as unknown as BlobPart], { type: backup.fileMime || 'application/octet-stream' }),
        mime: backup.fileMime || 'application/octet-stream',
        name: backup.book.title,
      })
    }
  })
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}
