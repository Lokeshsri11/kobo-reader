/**
 * Generates a realistic text-based PDF to exercise the conversion pipeline:
 * running headers, page numbers, hyphenated line breaks, first-line indents,
 * a paragraph spanning a page break, two chapters with big headings,
 * a bullet list, and generous paragraph gaps. Pure JS, no dependencies.
 */
import { writeFileSync } from 'node:fs'

const W = 612, H = 792
const MARGIN = 72

function esc(s) {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

// --- the "book" ---
const para = (words) => words
const p1 = para(`It was a quiet evening at the Night Library when Mara first noticed the small door behind the poetry shelves. She had worked in the building for three years and had never seen it before, which was strange, because Mara believed she knew every centimeter of this place. The handle was cold and the wood was darker than the shelves around it, almost as if the door had been waiting for someone patient enough to look. She hesitated for only a moment before turning it, and the hinge made no sound at all, which somehow made everything stranger.`)
const p2 = para(`Inside, the air smelled of rain and old paper. A single lamp burned on a desk that stood exactly where the archives ended, and beside it sat a thin volume with no title on its spine. Mara picked it up carefully. The pages were warm, as though the book had been read only minutes ago, yet the dust on the desk was undisturbed. She opened the cover and found a single line written in dark ink: every reader finds here the story they were meant to carry home.`)
const p3 = para(`The librarian had warned her once, back when she still asked questions, that some rooms answer only when nobody is looking. Mara had laughed then. She did not laugh now. She copied the line into her notebook and closed the book, and the room felt smaller, though nothing had moved. When she looked up, the lamp was burning brighter than before.`
)
const p4 = para(`In the morning she told her friend Ana about the door, expecting the usual skepticism. Instead Ana went pale and said she had found the same room during her first week, and that she had promised herself never to return. They agreed to go together that night, which was the kind of promise people make when they want to be brave in company rather than alone.`)
const p5 = para(`That evening the library felt different, as buildings do after dark. The radiators ticked. Somewhere upstairs a window had been left open a hand's width. They walked past the poetry shelves and Mara showed Ana the seam in the wood, and Ana touched it with two fingers, the way you check whether a stove is still hot.`)
const bulletLines = [
  'Bring the notebook and both copies of the floor plan.',
  'Do not read the title aloud, no matter what it says.',
  'Leave before the lamp goes out; it always goes out.',
]
const p6 = para(`The rules had been tucked into the notebook's back pocket in Ana's careful handwriting, each line pressed so hard into the page that it could be read from the other side like braille. Mara read them twice and put the paper away. Rules written in fear deserve at least that much attention.`)
const p7 = para(`When they opened the door together, the room on the other side was longer than the building could hold. The shelves ran straight back into a darkness the lamp could not finish, and the smell of rain was stronger now, though the sky outside had been dry for a week. Somewhere far down the aisle, a page turned by itself.`)
const p8 = para(`Ana said the word stop, quietly, the way you say a word you do not fully believe in. The sound did not echo. Mara understood then that the room was listening, and that everything they had read about it in the years of rumors was probably true, and that the truth was much less useful than the rumors made it sound.`)
const p9 = para(`They walked anyway, because that is what the door was for. At the end of the aisle stood a reading table with two chairs, and on the table lay the thin volume again, open now to a page that had not existed before. The ink was still drying. It said: welcome back.`
)
const p10 = para(`Afterwards they argued about the meaning of it over cheap coffee while the city woke up around them. Ana wanted to report the room; Mara wanted to keep it. They compromised the way friends do, by promising to decide tomorrow, and by each privately deciding that tomorrow meant something different.`)
const p11 = para(`The building, for its part, went back to being an ordinary library with an extraordinary rumor attached to it. The poetry shelves settled. The radiators ticked at their usual pace. And behind them, exactly where it had always been, the small door waited for the next patient pair of hands, in no hurry at all, keeping the lamp lit.`)

const parasC1 = [p1, p2, p3, p4, p5]
const parasC2 = [p6, p7, p8, p9, p10, p11]
const CHAPTER1_TITLE = 'Chapter 1 — The Door Behind the Shelves'
const CHAPTER2_TITLE = 'Chapter 2 — The Rules of the Room'
const HEADER = 'THE NIGHT LIBRARY - SAMPLE EDITION'

// body text layout: 11.5pt, leading 16
const FONT_SIZE = 11.5
const LEADING = 16
const INDENT = 18
const CHARS_PER_LINE = 68

function wrap(text) {
  const words = text.split(' ')
  const lines = []
  let cur = ''
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > CHARS_PER_LINE) {
      lines.push(cur.trim())
      cur = w
    } else {
      cur = (cur + ' ' + w).trim()
    }
  }
  if (cur) lines.push(cur)
  return lines
}

/** insert hyphenated break in the middle of a chosen paragraph */
function hyphenate(lines, lineIdx, word) {
  const idx = lines[lineIdx].lastIndexOf(word)
  if (idx < 0) return
  const cut = Math.ceil(word.length / 2)
  const first = word.slice(0, cut)
  const rest = word.slice(cut)
  lines[lineIdx] = lines[lineIdx].slice(0, idx) + first + '-'
  lines[lineIdx + 1] = rest + ' ' + (lines[lineIdx + 1] || '')
}

// layout into pages
const pages = []

function newPage() {
  const ops = []
  pages.push(ops)
  return ops
}
function textOp(ops, font, size, x, y, s) {
  ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${esc(s)}) Tj ET`)
}

function layoutChapters() {
  // Chapter 1: p1, p2, p3(partial, spans page break), then p4, p5
  // Chapter 2: bullets, p6, p7, p8, p9, p10, p11
  let ops = newPage()
  textOp(ops, 'F2', 20, MARGIN, H - 100, CHAPTER1_TITLE)
  let y = H - 150

  let pageno = 1

  const emitParagraphs = (paras, chapter2) => {
    for (const [pi, ptext] of paras.entries()) {
      const lines = wrap(ptext)
      if (pi === 1) hyphenate(lines, 2, 'carefully') // "care-ful-ly" split
      let first = true
      for (const line of lines) {
        if (y < MARGIN + 70) {
          // footer + new page
          ops = newPage()
          y = H - 110
        }
        const x = MARGIN + (first && pi > 0 ? INDENT : 0)
        textOp(ops, 'F1', FONT_SIZE, x, y, line)
        y -= LEADING
        first = false
      }
      y -= LEADING * 0.9 // paragraph gap
      if (chapter2 && pi === 0) {
        // bullets after first paragraph of ch2
        for (const b of bulletLines) {
          textOp(ops, 'F1', FONT_SIZE, MARGIN + 6, y, '- ' + b)
          y -= LEADING
        }
        y -= LEADING * 0.6
      }
    }
  }

  emitParagraphs(parasC1, false)

  // start chapter 2 on a fresh page with its own heading
  ops = newPage()
  textOp(ops, 'F2', 20, MARGIN, H - 100, CHAPTER2_TITLE)
  y = H - 150
  emitParagraphs(parasC2, true)

  // stamp headers & page numbers on all pages
  pages.forEach((pageOps, i) => {
    textOp(pageOps, 'F1', 9, W / 2 - 90, H - 42, HEADER)
    textOp(pageOps, 'F1', 9, W / 2 - 12, 34, String(i + 1))
  })
}

layoutChapters()

// --- assemble the PDF ---
const objects = []
const nPages = pages.length
const firstPageObj = 5

objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
const kids = pages.map((_, i) => `${firstPageObj + i * 2} 0 R`).join(' ')
objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${nPages} /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`
objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'

pages.forEach((ops, i) => {
  const pageObj = firstPageObj + i * 2
  const contentObj = pageObj + 1
  objects[pageObj] = `<< /Type /Page /Parent 2 0 R /Contents ${contentObj} 0 R >>`
  const stream = ops.join('\n')
  objects[contentObj] = { stream }
})

let pdf = '%PDF-1.4\n'
const offsets = []
const maxObj = firstPageObj + nPages * 2 - 1
for (let i = 1; i <= maxObj; i++) {
  offsets[i] = pdf.length
  const o = objects[i]
  if (typeof o === 'string') {
    pdf += `${i} 0 obj\n${o}\nendobj\n`
  } else {
    const body = Buffer.from(o.stream, 'latin1')
    pdf += `${i} 0 obj\n<< /Length ${body.length} >>\nstream\n${o.stream}\nendstream\nendobj\n`
  }
}
const xrefStart = pdf.length
pdf += `xref\n0 ${maxObj + 1}\n0000000000 65535 f \n`
for (let i = 1; i <= maxObj; i++) {
  pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
}
pdf += `trailer\n<< /Size ${maxObj + 1} /Root 1 0 R /Info << /Title (The Night Library) /Author (M. Vale) >> >>\nstartxref\n${xrefStart}\n%%EOF\n`

writeFileSync(new URL('../sample-book.pdf', import.meta.url), Buffer.from(pdf, 'latin1'))
console.log(`Wrote sample-book.pdf with ${nPages} pages, ${(pdf.length / 1024).toFixed(1)} KB`)
