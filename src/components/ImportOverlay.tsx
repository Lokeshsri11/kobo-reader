const STAGE_LABEL: Record<string, string> = {
  reading: 'Reading file…',
  extracting: 'Extracting text…',
  reconstructing: 'Rebuilding paragraphs & chapters…',
  cover: 'Generating cover…',
  done: 'Finishing…',
}

interface ImportOverlayProps {
  fileName: string
  progress: { stage: string; page: number; total: number }
}

/** Modal shown while a book is being imported & converted. */
export function ImportOverlay({ fileName, progress }: ImportOverlayProps) {
  const stage = STAGE_LABEL[progress.stage] ?? progress.stage
  const totalPages = progress.total || 1
  const frac = progress.stage === 'extracting' ? progress.page / totalPages : progress.stage === 'done' ? 1 : 0.06
  const pct = Math.min(100, Math.round(frac * 100))

  return (
    <div className="import-overlay">
      <div className="import-card">
        <h3>Preparing your book</h3>
        <p className="ic-file">{fileName}</p>
        <div className="stage">{stage}</div>
        <div className="import-progress"><i style={{ width: `${pct}%` }} /></div>
      </div>
    </div>
  )
}
