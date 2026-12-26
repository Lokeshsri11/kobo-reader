/**
 * Synthesize a minimal, valid EPUB from a Wikisource work, entirely in the
 * browser. The MediaWiki API is CORS-friendly, which makes Wikisource the
 * one major free catalog whose texts can be delivered end-to-end from a
 * static site. The generated file feeds straight into the normal EPUB
 * importer, so discovered books get chapters, progress, bookmarks —
 * everything a regular import gets.
 *
 * Wikisource work roots (e.g. "A Tale of Two Cities") are usually index
 * pages: the actual text lives in subpages linked from the root ("…/Book
 * the First", "… (1898)/Chapter I"). The builder therefore walks one level
 * of subpage links and stitches everything together in link order.
 */
import JSZip from 'jszip'

interface ChapterDraft {
  title: string
  blocks: string[] // plain-text paragraphs
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const MAX_CHAPTERS = 400
const MAX_SUBPAGES = 80
const SUBPAGE_CONCURRENCY = 4
const FETCH_TIMEOUT = 90_000

async function fetchParseHtml(pageTitle: string, signal?: AbortSignal): Promise<Document> {
  const api =
    `https://en.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}` +
    '&prop=text&format=json&origin=*'
  const res = await fetch(api, { signal: signal ?? AbortSignal.timeout(FETCH_TIMEOUT) })
  if (!res.ok) throw new Error(`Wikisource error (HTTP ${res.status})`)
  const data = (await res.json()) as { parse?: { text?: { '*'?: string } } }
  const html = data?.parse?.text?.['*']
  if (!html) throw new Error('This text could not be loaded from Wikisource.')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc
    .querySelectorAll('script, style, .pagenum, .mw-editsection, .editsection')
    .forEach((el) => el.remove())
  return doc
}

/**
 * Subpage links look like "Title/Part" or "Title (1898)/Part" — same root
 * title (optionally with an edition disambiguation), exactly one level deep.
 * Chapter-level links ("Title/Book/Chapter") are skipped: their parent page
 * already transcludes them, so following both would duplicate the text.
 * Scan namespace pages are excluded.
 */
function collectSubpageTitles(root: Document, pageTitle: string): string[] {
  const escaped = pageTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^${escaped}(?:\\s*\\([^)]*\\))?\\/([^/]+)$`)
  const seen = new Set<string>()
  const out: string[] = []
  for (const a of [...root.querySelectorAll<HTMLAnchorElement>('a[href^="/wiki/"]')]) {
    const raw = decodeURIComponent(a.getAttribute('href')!.slice('/wiki/'.length)).replace(/_/g, ' ').replace(/#.*$/, '')
    const m = raw.match(re)
    if (!m || m[1].startsWith('Page:')) continue
    if (seen.has(raw)) continue
    seen.add(raw)
    out.push(raw)
    if (out.length >= MAX_SUBPAGES) break
  }
  return out
}

function proseLength(doc: Document): number {
  const root = doc.querySelector('.mw-parser-output') ?? doc.body
  return (root.textContent ?? '').replace(/\s+/g, ' ').trim().length
}

/** Work-root pages are linked from disambiguation pages as "Title (Edition)". */
function findEditionRoot(root: Document, pageTitle: string, visited: Set<string>): string | null {
  // edition links live at the base-title level: from "Title (X)" they point
  // to "Title" or "Title (Other edition)"
  const base = pageTitle.replace(/\s*\([^)]*\)$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^${base}(\\s*\\([^)]+\\))?$`)
  let plain: string | null = null
  for (const a of [...root.querySelectorAll<HTMLAnchorElement>('a[href^="/wiki/"]')]) {
    const raw = decodeURIComponent(a.getAttribute('href')!.slice('/wiki/'.length)).replace(/_/g, ' ').replace(/#.*$/, '')
    const m = raw.match(re)
    if (!m || visited.has(raw) || raw === pageTitle) continue
    if (m[1]) return raw // prefer an edition root like "Title (1898)"
    plain = plain ?? raw
  }
  return plain
}

/**
 * Landing on a search hit like "A Tale of Two Cities" often yields a
 * disambiguation page. Hop through edition roots (at most 3 hops) until a
 * page with real prose or subpages appears.
 */
async function resolveWorkRoot(pageTitle: string, signal: AbortSignal | undefined, depth = 0, visited = new Set<string>()): Promise<{ title: string; doc: Document }> {
  visited.add(pageTitle)
  const doc = await fetchParseHtml(pageTitle, signal)
  if (collectSubpageTitles(doc, pageTitle).length > 0 || proseLength(doc) > 4000 || depth >= 3) {
    return { title: pageTitle, doc }
  }
  const next = findEditionRoot(doc, pageTitle, visited)
  if (!next) return { title: pageTitle, doc }
  return resolveWorkRoot(next, signal, depth + 1, visited)
}

/**
 * Fetch a list of page titles with limited concurrency, preserving order.
 * A failed page yields an empty document instead of aborting the book.
 */
async function fetchAllInOrder(titles: string[], signal?: AbortSignal): Promise<Document[]> {
  const docs: Document[] = new Array(titles.length)
  let cursor = 0
  const worker = async () => {
    for (;;) {
      const i = cursor++
      if (i >= titles.length) return
      try {
        docs[i] = await fetchParseHtml(titles[i], signal)
      } catch {
        docs[i] = new DOMParser().parseFromString('<body></body>', 'text/html')
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(SUBPAGE_CONCURRENCY, titles.length) }, worker))
  return docs
}

/**
 * Wikisource work structure varies:
 *   Title           → full text (poems, short works)
 *   Title/Chapter N → chapters directly under the root
 *   Title/Book X    → thin wrapper pages whose children Title/Book X/Ch Y
 *                     hold the real prose
 * Resolve to the pages that actually contain prose: recurse one level into
 * children that have children, and keep leaf pages themselves.
 */
async function collectLeafPages(rootDoc: Document, workTitle: string, signal?: AbortSignal): Promise<{ title: string; doc: Document }[]> {
  const direct = collectSubpageTitles(rootDoc, workTitle)
  if (!direct.length) return [{ title: workTitle, doc: rootDoc }]
  const directDocs = await fetchAllInOrder(direct, signal)
  const leaves: { title: string; doc: Document }[] = []
  for (let i = 0; i < direct.length; i++) {
    const grand = collectSubpageTitles(directDocs[i], direct[i])
    if (grand.length) {
      const grandDocs = await fetchAllInOrder(grand, signal)
      grand.forEach((g, j) => leaves.push({ title: g, doc: grandDocs[j] }))
    } else {
      leaves.push({ title: direct[i], doc: directDocs[i] })
    }
  }
  return leaves
}

/** Split a parsed page into chapters at headings, flattening blocks to text. */
function structureChapters(doc: Document, fallbackTitle: string): ChapterDraft[] {
  const root = doc.querySelector('.mw-parser-output') ?? doc.body
  const chapters: ChapterDraft[] = []
  let current: ChapterDraft = { title: '', blocks: [] }

  const flush = () => {
    if (current.title || current.blocks.length) chapters.push(current)
  }

  for (const el of [...root.children]) {
    const tag = el.tagName.toLowerCase()
    // drop reference lists, edit links, metadata boxes — not prose
    if (el.classList.contains('reflist') || el.classList.contains('metadata') || el.id === 'toc') continue
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    // prev/next chapter navigation leaks (← Parent / Chapter II →)
    if (text.includes('←') || text.includes('→')) continue
    // bare scan page numbers
    if (/^\d{1,4}$/.test(text)) continue
    if (/^h[1-6]$/.test(tag)) {
      flush()
      current = { title: text, blocks: [] }
    } else {
      // keep whole blocks (paragraphs, lists, table text) as one paragraph each
      current.blocks.push(text)
    }
  }
  flush()
  if (chapters.length === 1 && !chapters[0].title) chapters[0].title = fallbackTitle
  return chapters
}

export async function buildWikisourceEpub(pageTitle: string, signal?: AbortSignal): Promise<Blob> {
  const work = await resolveWorkRoot(pageTitle, signal)
  const workTitle = work.title
  const leaves = await collectLeafPages(work.doc, workTitle, signal)

  const chapters: ChapterDraft[] = []
  const rootChapters = structureChapters(work.doc, workTitle)
  const rootProse = rootChapters.reduce((n, c) => n + c.blocks.join(' ').length, 0)
  // Edition roots transclude their subpages — keep root prose only when it is
  // short front matter (a header/license), never as a duplicate of the books.
  if (leaves.length === 1 && leaves[0].title === workTitle) chapters.push(...rootChapters)
  else if (rootProse < 4000) chapters.push(...rootChapters)
  for (const leaf of leaves) {
    if (leaf.title === workTitle) continue
    const short = leaf.title.slice(leaf.title.lastIndexOf('/') + 1)
    for (const c of structureChapters(leaf.doc, short)) chapters.push(c)
  }
  if (!chapters.length) throw new Error('No readable content found in this text.')
  if (chapters.length > MAX_CHAPTERS) chapters.length = MAX_CHAPTERS

  const title = workTitle
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const bookUrl = `https://en.wikisource.org/wiki/${encodeURIComponent(workTitle.replace(/ /g, '_'))}`

  const zip = new JSZip()
  // mimetype must be the first entry and uncompressed (EPUB spec)
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
  )

  const manifest = chapters
    .map((_, i) => `    <item id="ch${i}" href="ch${i}.xhtml" media-type="application/xhtml+xml"/>`)
    .join('\n')
  const spine = chapters.map((_, i) => `    <itemref idref="ch${i}"/>`).join('\n')
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${esc(bookUrl)}</dc:identifier>
    <dc:title>${esc(title)}</dc:title>
    <dc:language>en</dc:language>
    <dc:source>${esc(bookUrl)}</dc:source>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${manifest}
  </manifest>
  <spine>
${spine}
  </spine>
</package>`,
  )

  const navItems = chapters
    .map((c, i) => `      <li><a href="ch${i}.xhtml">${esc(c.title || `Part ${i + 1}`)}</a></li>`)
    .join('\n')
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><title>${esc(title)}</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>${esc(title)}</h1>
    <ol>
${navItems}
    </ol>
  </nav>
</body>
</html>`,
  )

  chapters.forEach((c, i) => {
    const heading = c.title ? `    <h2>${esc(c.title)}</h2>\n` : ''
    const paras = c.blocks.map((b) => `    <p>${esc(b)}</p>`).join('\n')
    zip.file(
      `OEBPS/ch${i}.xhtml`,
      `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head><title>${esc(c.title || title)}</title></head>
<body>
${heading}${paras}
</body>
</html>`,
    )
  })

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE',
  })
}
