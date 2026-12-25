import { Sheet } from './Sheet'
import { FONTS, THEMES, resetSettings, useSettings, type ReaderSettings } from '../state/settings'

interface Props {
  onClose: () => void
  literataAvailable: boolean
}

const SIZE_STEPS = [15, 16, 17, 18, 19, 20, 21, 22, 24, 26, 28, 30]
const WEIGHT_STEPS: { v: number; label: string }[] = [
  { v: 300, label: 'Light' },
  { v: 400, label: 'Regular' },
  { v: 500, label: 'Medium' },
  { v: 600, label: 'Semibold' },
]

export function SettingsSheet({ onClose, literataAvailable }: Props) {
  const [s, update] = useSettings()
  const fonts = FONTS.filter((f) => !f.bundled || literataAvailable)

  return (
    <Sheet title="Reading settings" onClose={onClose}>
      <div style={{ paddingBottom: 4 }}>
        <ThemeGroup s={s} update={update} />
        <SliderGroup
          label="Brightness"
          min={0.55} max={1} step={0.05}
          value={s.brightness}
          onChange={(v) => update({ brightness: v })}
          format={(v) => (v === 1 ? 'system' : `${Math.round(v * 100)}% dimmed`)}
        />
        <FontGroup fonts={fonts} s={s} update={update} />
        <SizeGroup s={s} update={update} />
        <WeightGroup s={s} update={update} />
        <SliderGroup
          label="Line height"
          min={1.3} max={2.1} step={0.05}
          value={s.lineHeight}
          onChange={(v) => update({ lineHeight: v })}
          format={(v) => v.toFixed(2)}
        />
        <SliderGroup
          label="Paragraph spacing"
          min={0.4} max={1.8} step={0.1}
          value={s.paraSpacing}
          onChange={(v) => update({ paraSpacing: v })}
          format={(v) => `${v.toFixed(1)} em`}
        />
        <SliderGroup
          label="Page margins"
          min={0.5} max={2} step={0.1}
          value={s.marginScale}
          onChange={(v) => update({ marginScale: v })}
          format={(v) => (v === 1 ? 'normal' : v < 1 ? 'narrow' : v < 1.5 ? 'wide' : 'very wide')}
        />
        <AlignGroup s={s} update={update} />
        <InvertPdfGroup s={s} update={update} />
        <button className="reset-btn" onClick={resetSettings}>Reset all to defaults</button>
        <p style={{ fontSize: 11.5, color: 'var(--ink-faint)', textAlign: 'center', margin: '6px 0 0' }}>
          Pages re-paginate automatically when typography changes.
        </p>
      </div>
    </Sheet>
  )
}

function ThemeGroup({ s, update }: { s: ReaderSettings; update: (p: Partial<ReaderSettings>) => void }) {
  return (
    <div className="set-group">
      <p className="set-label">Theme</p>
      <div className="theme-row">
        {THEMES.map((t) => (
          <button
            key={t.id}
            className={`theme-chip ${s.theme === t.id ? 'selected' : ''}`}
            onClick={() => update({ theme: t.id })}
          >
            <span className="theme-dot" style={{ background: t.swatch }} />
            <span className="tc-label">{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function FontGroup({ fonts, s, update }: {
  fonts: typeof FONTS
  s: ReaderSettings
  update: (p: Partial<ReaderSettings>) => void
}) {
  return (
    <div className="set-group">
      <p className="set-label">Typeface</p>
      <div className="font-row">
        {fonts.map((f) => (
          <button
            key={f.id}
            className={`font-chip ${s.font === f.id ? 'selected' : ''}`}
            style={{ fontFamily: f.stack }}
            onClick={() => update({ font: f.id })}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function SizeGroup({ s, update }: { s: ReaderSettings; update: (p: Partial<ReaderSettings>) => void }) {
  const idx = SIZE_STEPS.indexOf(s.fontSize) >= 0 ? SIZE_STEPS.indexOf(s.fontSize) : 4
  const step = (d: number) => {
    const next = SIZE_STEPS[Math.min(SIZE_STEPS.length - 1, Math.max(0, idx + d))]
    update({ fontSize: next })
  }
  return (
    <div className="set-group">
      <p className="set-label">Text size</p>
      <div className="stepper-row">
        <button className="stepper-btn" onClick={() => step(-1)} disabled={idx === 0} style={{ opacity: idx === 0 ? 0.4 : 1 }}>A−</button>
        <span className="stepper-val">{s.fontSize} px</span>
        <button className="stepper-btn" onClick={() => step(1)} disabled={idx === SIZE_STEPS.length - 1} style={{ opacity: idx === SIZE_STEPS.length - 1 ? 0.4 : 1 }}>A+</button>
      </div>
    </div>
  )
}

function WeightGroup({ s, update }: { s: ReaderSettings; update: (p: Partial<ReaderSettings>) => void }) {
  const supportsWeight = s.font === 'literata' // variable font; system serif weights vary
  if (!supportsWeight) return null
  return (
    <div className="set-group">
      <p className="set-label">Weight</p>
      <div className="seg-row">
        {WEIGHT_STEPS.map((w) => (
          <button
            key={w.v}
            className={s.fontWeight === w.v ? 'selected' : ''}
            onClick={() => update({ fontWeight: w.v })}
          >
            {w.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function SliderGroup({ label, min, max, step, value, onChange, format }: {
  label: string
  min: number; max: number; step: number
  value: number
  onChange: (v: number) => void
  format: (v: number) => string
}) {
  return (
    <div className="set-group">
      <p className="set-label">{label}</p>
      <div className="slider-row">
        <input
          className="rv-slider"
          type="range" min={min} max={max} step={step} value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
        />
        <span style={{ fontSize: 12, color: 'var(--ink-secondary)', minWidth: 62, textAlign: 'right' }}>{format(value)}</span>
      </div>
    </div>
  )
}

function AlignGroup({ s, update }: { s: ReaderSettings; update: (p: Partial<ReaderSettings>) => void }) {
  return (
    <div className="set-group">
      <p className="set-label">Alignment</p>
      <div className="seg-row">
        <button className={s.align === 'left' ? 'selected' : ''} onClick={() => update({ align: 'left' })}>Left</button>
        <button className={s.align === 'justify' ? 'selected' : ''} onClick={() => update({ align: 'justify' })}>Justified</button>
      </div>
    </div>
  )
}

function InvertPdfGroup({ s, update }: { s: ReaderSettings; update: (p: Partial<ReaderSettings>) => void }) {
  return (
    <div className="set-group">
      <p className="set-label">Original PDF in dark themes</p>
      <div className="seg-row">
        <button className={s.invertPdf ? 'selected' : ''} onClick={() => update({ invertPdf: true })}>Invert pages</button>
        <button className={!s.invertPdf ? 'selected' : ''} onClick={() => update({ invertPdf: false })}>Keep white</button>
      </div>
    </div>
  )
}
