/** Shared types for the Discover feature (book catalogs & search). */

export type SourceId = 'wikisource' | 'gutenberg' | 'openlibrary' | 'archive'

export type DiscoverFormatKind = 'epub' | 'pdf'

export interface DiscoverFormat {
  kind: DiscoverFormatKind
  /** Direct download URL… */
  url: string
  /** …or a client-side builder (e.g. synthesize an EPUB from a CORS-friendly API). */
  build?: () => Promise<Blob>
}

export interface DiscoverBook {
  /** Stable merge key: normalized title + first-author surname (cross-source dedupe). */
  key: string
  /** Catalogs this edition was found in (dedupe merges multiple). */
  sources: { id: SourceId; label: string }[]
  title: string
  authors: string[]
  description: string | null
  coverUrl: string | null
  /** Directly downloadable formats (EPUB preferred over PDF). */
  formats: DiscoverFormat[]
  /** Legitimate read/borrow page for lending-only books. */
  borrowUrl: string | null
  license: string | null
}

export interface SourceError {
  id: SourceId
  label: string
  message: string
}

export interface SourceResult {
  books: DiscoverBook[]
  hasMore: boolean
}

export const SOURCE_LABELS: Record<SourceId, string> = {
  wikisource: 'Wikisource',
  gutenberg: 'Project Gutenberg',
  openlibrary: 'Open Library',
  archive: 'Internet Archive',
}
