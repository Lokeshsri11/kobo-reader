/**
 * Catalog adapters for Discover. Each adapter talks to an official API or
 * catalogue feed (no scraping) and maps results to the shared DiscoverBook
 * shape.
 *
 * Why most sources are link-only: a static site (GitHub Pages) cannot proxy
 * downloads, and CORS only allows browser fetches when the *host* opts in.
 * Verified facts that shape this file:
 *   - openlibrary.org search API      → CORS ✔ (metadata only)
 *   - archive.org search/metadata API → CORS ✔
 *   - archive.org /download/ files    → CORS ✖ (so Open Library "public scan"
 *     links cannot be fetched from a browser either — they redirect there)
 *   - gutenberg.org ebook files       → CORS ✖ (gutendex metadata may still
 *     load, but its file URLs point at gutenberg.org)
 *   - standardebooks.org OPDS feeds   → HTTP 401 + CORS ✖ (adapter removed)
 *   - wikisource.org MediaWiki API    → CORS ✔ — the one catalog whose texts
 *     we can deliver end-to-end, by synthesizing the EPUB client-side from
 *     the parsed HTML (see epubBuilder.ts).
 */

import type { DiscoverBook, DiscoverFormat, SourceResult } from './types'
import { buildWikisourceEpub } from './epubBuilder'
import { hasProxy } from './proxy'

const jsonHeaders = { Accept: 'application/json' }

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { signal, headers: jsonHeaders })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

function stripHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim()
}

function truncate(s: string | null, max: number): string | null {
  if (!s) return null
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

/** Gutenberg stores names as "Dickens, Charles" — flip to natural order. */
function naturalName(name: string): string {
  const m = name.match(/^([^,]+),\s*(.+)$/)
  return m ? `${m[2].trim()} ${m[1].trim()}` : name.trim()
}

function makeKey(title: string, authors: string[]): string {
  const norm = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|a|an|of|and)\b/g, '')
    .trim()
  const first = authors[0] ?? ''
  const surname = first.split(/\s+/).pop()?.toLowerCase() ?? ''
  return `${norm}|${surname}`
}

// ---------------------------------------------------------------- Wikisource (search + client-side EPUB)

const WIKISOURCE_API = 'https://en.wikisource.org/w/api.php'

export async function searchWikisource(query: string, page: number, signal?: AbortSignal): Promise<SourceResult> {
  const offset = (page - 1) * 20
  const url =
    `${WIKISOURCE_API}?action=query&list=search&srnamespace=0` +
    `&srsearch=${encodeURIComponent(query)}&srlimit=20&sroffset=${offset}` +
    `&format=json&origin=*`
  const data = (await getJson(url, signal)) as {
    query?: { searchinfo?: { totalhits?: number }; search?: { title: string; snippet: string }[] }
  }
  const hits = data.query?.search ?? []
  const books: DiscoverBook[] = hits
    // skip disambiguation pages — they produce book-shaped junk
    .filter((h) => !/may refer to|disambiguation/i.test(h.snippet))
    .map((h) => ({
    key: makeKey(h.title, []),
    sources: [{ id: 'wikisource', label: 'Wikisource' }],
    title: h.title,
    authors: [],
    // snippets embed scan page ids ("…Dickens 1583185A Christmas Carol…") — strip them
    description: truncate(stripHtml(h.snippet).replace(/\s?\b\d{5,}\b\s?/g, ' '), 280),
    coverUrl: null,
    // the EPUB is synthesized from the MediaWiki parse API at add-time
    formats: [
      { kind: 'epub', url: `ws:${encodeURIComponent(h.title)}`, build: () => buildWikisourceEpub(h.title) },
    ],
    borrowUrl: `https://en.wikisource.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`,
    license: 'Public domain / CC (Wikisource)',
  }))
  const total = data.query?.searchinfo?.totalhits ?? 0
  return { books, hasMore: offset + hits.length < total }
}

// ---------------------------------------------------------------- Project Gutenberg (Gutendex metadata, link-only)

interface GutendexBook {
  id: number
  title: string
  authors: { name: string }[]
  formats: Record<string, string>
  copyright: boolean | null
}

export async function searchGutenberg(query: string, page: number, signal?: AbortSignal): Promise<SourceResult> {
  const q = query.trim()
  const url = q
    ? `https://gutendex.com/books/?search=${encodeURIComponent(q)}&page=${page}`
    : `https://gutendex.com/books/?page=${page}` // no query: default order = most downloaded
  const data = await getJson(url, signal) as { results?: GutendexBook[]; next?: string | null }
  const books: DiscoverBook[] = []
  for (const b of data.results ?? []) {
    // gutenberg.org files send no CORS headers — without the download proxy
    // the card can only link to the book's page
    const formats: DiscoverFormat[] = []
    if (hasProxy()) {
      if (b.formats['application/epub+zip']) formats.push({ kind: 'epub', url: b.formats['application/epub+zip'] })
      if (b.formats['application/pdf']) formats.push({ kind: 'pdf', url: b.formats['application/pdf'] })
    }
    const authors = (b.authors ?? []).map((a) => naturalName(a.name)).filter(Boolean)
    books.push({
      key: makeKey(b.title, authors),
      sources: [{ id: 'gutenberg', label: 'Project Gutenberg' }],
      title: b.title,
      authors,
      description: null,
      coverUrl: b.formats['image/jpeg'] ?? null,
      formats,
      borrowUrl: `https://www.gutenberg.org/ebooks/${b.id}`,
      license: b.copyright === false ? 'Public domain' : null,
    })
  }
  return { books, hasMore: !!data.next }
}

// ---------------------------------------------------------------- Open Library (search, link-only)

interface OlDoc {
  key?: string
  title?: string
  author_name?: string[]
  first_sentence?: string | string[] | { value?: string }
  cover_i?: number
  ia?: string[]
  ebook_access?: string
  public_scan_b?: boolean
}

export async function searchOpenLibrary(query: string, page: number, signal?: AbortSignal): Promise<SourceResult> {
  const fields = 'key,title,author_name,first_sentence,cover_i,ebook_access,public_scan_b'
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&page=${page}&limit=20&fields=${fields}`
  const data = await getJson(url, signal) as { numFound?: number; docs?: OlDoc[] }
  const books: DiscoverBook[] = []
  for (const d of data.docs ?? []) {
    if (!d.key || !d.title) continue
    const fs = d.first_sentence
    const sentence = Array.isArray(fs) ? fs[0] : typeof fs === 'object' && fs ? fs.value ?? null : fs ?? null
    const ia = d.ia?.find((id) => !id.endsWith('_0')) ?? d.ia?.[0]
    const isPublic = d.ebook_access === 'public' || d.public_scan_b === true
    const borrowUrl = d.ebook_access && d.ebook_access !== 'no_ebook' ? `https://openlibrary.org${d.key}` : null
    // public scans live on archive.org/download which is CORS-blocked —
    // offer files only when the download proxy is configured
    const formats: DiscoverFormat[] = []
    if (isPublic && ia && hasProxy()) {
      formats.push({ kind: 'epub', url: `https://archive.org/download/${ia}/${ia}.epub` })
      formats.push({ kind: 'pdf', url: `https://archive.org/download/${ia}/${ia}.pdf` })
    }
    if (!formats.length && !borrowUrl) continue
    const authors = d.author_name ?? []
    books.push({
      key: makeKey(d.title, authors),
      sources: [{ id: 'openlibrary', label: 'Open Library' }],
      title: d.title,
      authors,
      description: truncate(sentence, 280),
      coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
      // public scans live on archive.org/download which is CORS-blocked — link instead
      formats: [],
      borrowUrl,
      license: d.public_scan_b || d.ebook_access === 'public' ? 'Public scan (Internet Archive)' : null,
    })
  }
  const numFound = data.numFound ?? 0
  return { books, hasMore: page * 20 < numFound }
}

// ---------------------------------------------------------------- Internet Archive (search, link-only)

interface IaDoc {
  identifier?: string
  title?: string | string[]
  creator?: string | string[]
  description?: string | string[]
  licenseurl?: string
}

const IA_PUBLIC_DOMAIN = /publicdomain|creativecommons/i

export async function searchArchive(query: string, page: number, signal?: AbortSignal): Promise<SourceResult> {
  const q = `(${query}) AND mediatype:texts`
  const url =
    'https://archive.org/advancedsearch.php?' +
    `q=${encodeURIComponent(q)}` +
    '&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=description&fl[]=licenseurl' +
    '&sort[]=downloads desc&rows=20' +
    `&page=${page}&output=json`
  const data = await getJson(url, signal) as {
    response?: { numFound?: number; docs?: IaDoc[] }
  }
  const books: DiscoverBook[] = []
  for (const d of data.response?.docs ?? []) {
    if (!d.identifier || !d.title) continue
    const title = Array.isArray(d.title) ? d.title[0] : d.title
    const authors = (Array.isArray(d.creator) ? d.creator : d.creator ? [d.creator] : []).slice(0, 4)
    const description = Array.isArray(d.description) ? d.description[0] : d.description
    const publicDomain = !!d.licenseurl && IA_PUBLIC_DOMAIN.test(d.licenseurl)
    const formats: DiscoverFormat[] =
      publicDomain && hasProxy()
        ? [
            { kind: 'epub', url: `ia:${d.identifier}` },
            { kind: 'pdf', url: `ia:${d.identifier}` },
          ]
        : []
    books.push({
      key: makeKey(title, authors),
      sources: [{ id: 'archive', label: 'Internet Archive' }],
      title,
      authors,
      description: truncate(stripHtml(description ?? ''), 280),
      coverUrl: `https://archive.org/services/img/${d.identifier}`,
      formats,
      borrowUrl: `https://archive.org/details/${d.identifier}`,
      license: publicDomain ? 'Public domain / CC (Internet Archive)' : null,
    })
  }
  const numFound = data.response?.numFound ?? 0
  return { books, hasMore: page * 20 < numFound }
}

/** Resolve an `ia:<identifier>` format URL to a real file URL via the metadata API (cached). */
const iaFileCache = new Map<string, Promise<string | null>>()

export function resolveArchiveFile(identifier: string, kind: 'epub' | 'pdf', signal?: AbortSignal): Promise<string | null> {
  const cacheKey = `${identifier}|${kind}`
  let hit = iaFileCache.get(cacheKey)
  if (!hit) {
    hit = (async () => {
      const meta = (await getJson(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, signal)) as {
        files?: { name: string; size?: string; private?: boolean }[]
      }
      const candidates = (meta.files ?? []).filter(
        (f) => f.name.toLowerCase().endsWith(`.${kind}`) && !f.private,
      )
      if (!candidates.length) return null
      const exact = candidates.find((f) => f.name === `${identifier}.${kind}`)
      const pick = exact ?? [...candidates].sort((a, b) => Number(a.size ?? 0) - Number(b.size ?? 0))[0]
      return `https://archive.org/download/${identifier}/${encodeURIComponent(pick.name)}`
    })()
    iaFileCache.set(cacheKey, hit)
    hit.catch(() => iaFileCache.delete(cacheKey))
  }
  return hit
}
