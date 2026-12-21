import Dexie, { type Table } from 'dexie'
import type { Book, Chapter } from '../types'

/** Original file (PDF/EPUB) kept as a Blob, separate from metadata so
 *  listing the library never loads megabytes of file data. */
export interface StoredFile {
  bookId: string
  blob: Blob
  mime: string
  name: string
}

export class KoboDatabase extends Dexie {
  books!: Table<Book, string>
  files!: Table<StoredFile, string>
  chapters!: Table<Chapter, [string, number]>

  constructor() {
    super('kobo-reader')
    this.version(1).stores({
      // Non-unique indexes only (Dexie is not relational) — id is the primary key.
      books: 'id, lastOpenedAt, addedAt, title',
      files: 'bookId',
      chapters: '[bookId+index]',
    })
  }
}

export const db = new KoboDatabase()
