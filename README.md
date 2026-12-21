# kobo. — Personal E-Reader (PWA)

A private, offline-first personal e-reader for the browser, inspired by the reading
experience of Kobo eReaders. Import PDF (and EPUB) books on your iPhone or desktop;
text-based PDFs are rebuilt into a comfortable, reflowable ebook layout with real
typography, themes, bookmarks and automatic reading position.

**Live app:** https://lokeshsri11.github.io/kobo-reader/

## Highlights

- **PDF → reflowable book engine** — extracts layout-aware lines (PDF.js), strips
  running headers/footers/page numbers, detects 2-column layouts, rejoins
  hyphenated line breaks, reconstructs paragraphs across page breaks, detects
  headings/chapters, and measures conversion quality with an honest fallback to
  the original PDF view.
- **Real pagination** — content is laid out with CSS multi-columns; page counts
  derive from actual rendered content and re-paginate when typography or screen
  size changes.
- **Stable reading position** — stored as `chapter + paragraph id + character
  offset + percent`, so "page 56" survives font-size, margin and device changes.
  Saved on page turns, on app background (`visibilitychange`/`pagehide`), on a
  20 s backup timer, and on unmount.
- **Library** — Continue Reading strip (last chapter, page, %), covers, search,
  sort, rename, export original file, per-book JSON backup with content +
  progress, restore from backup, delete.
- **Reading settings** — Literata (bundled, offline) / Georgia / Charter / System,
  size, weight, line height, paragraph spacing, margins, alignment, and four
  themes (Classic cream, Paper, Sepia, Night).
- **PWA** — installable on iOS via Safari → Share → Add to Home Screen, offline
  via Workbox service worker, safe-area aware.
- **Privacy** — everything lives in IndexedDB on your device; nothing is uploaded.

## Honest limitations

- Scanned/image-only PDFs produce little reflowable text → the app detects this
  (quality: `poor`) and defaults to Original PDF mode.
- Complex layouts (tables, formulas, multi-column journals) convert imperfectly
  (quality: `fair`) — a banner explains this, and the original PDF is always one
  tap away.
- iOS Safari may evict website data after long disuse — export backups of books
  you care about (per-book backup includes the original file).

## Development

```bash
npm install
npm run dev          # local dev server
npm run sample       # regenerate sample-book.pdf (test book)
npm run build        # production build (relative base — works on any Pages path)
npm run preview      # serve the production build
npm run qa           # 28-check end-to-end suite in headless Chromium (needs preview on :4173)
```

The GitHub Actions workflow (`.github/workflows/deploy.yml`) builds and deploys
`dist/` to GitHub Pages on every push to `main`.
