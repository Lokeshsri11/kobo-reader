/** Core domain types shared across the app. */

export type BookFormat = 'pdf' | 'epub'

/** One reconstructed block of content (a paragraph or a heading). */
export interface Para {
  /** Stable content anchor — survives re-pagination. `${chapterIdx}-${n}` */
  id: string
  kind: 'p' | 'h1' | 'h2'
  text: string
  /** Original PDF page this block came from (1-based, for PDF mode sync + reference). */
  page?: number
}

export interface Chapter {
  index: number
  title: string
  paragraphs: Para[]
}

export type ConversionQuality = 'good' | 'fair' | 'poor'

export interface ReadingPosition {
  chapter: number
  /** Stable paragraph id within the chapter. */
  paraId: string
  /** Character offset of the first visible character in that paragraph. */
  charOffset?: number
  /** Last known rendered page (1-based) — a hint, not the source of truth. */
  page?: number
  /** Denormalized chapter title for library display. */
  chapterTitle?: string
  /** 0..100 across whole book by paragraph ordinal — stable across reflow. */
  percent: number
  updatedAt: number
}

export interface Bookmark {
  id: string
  chapter: number
  paraId: string
  /** Short preview of the paragraph for display. */
  snippet: string
  /** Denormalized chapter title for display. */
  chapterTitle: string
  /** Rendered page when the bookmark was created (display hint). */
  page: number
  /** Original PDF page this location came from (stable across reflow). */
  origPage?: number
  createdAt: number
}

export interface Highlight {
  id: string
  chapter: number
  paraId: string
  text: string
  /** yellow | green | pink | blue (older highlights default to yellow) */
  color?: 'yellow' | 'green' | 'pink' | 'blue'
  createdAt: number
}

export interface Book {
  id: string
  title: string
  author: string | null
  format: BookFormat
  cover: string | null // dataURL (small JPEG)
  addedAt: number
  lastOpenedAt: number
  progress: ReadingPosition | null
  bookmarks: Bookmark[]
  highlights: Highlight[]
  totalChapters: number
  /** ~word count of extracted content */
  wordCount: number
  quality: ConversionQuality
  /** sizes in bytes */
  originalSize: number
  pageCount: number
  /** accumulated reading time */
  totalReadMs?: number
  /** user-authored note about conversion, e.g. "scanned, reflow disabled" */
  notes?: string
}

/** Serialized backup envelope for export/import. */
export interface BookBackup {
  version: 1
  exportedAt: number
  book: Book
  chapters: Chapter[]
  /** base64 of the original file */
  fileBase64: string | null
  fileMime: string | null
}
