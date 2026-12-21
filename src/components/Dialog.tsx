import { useEffect, useState, type ReactNode } from 'react'

interface DialogProps {
  title: string
  body?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  inputInitial?: string
  inputPlaceholder?: string
  onConfirm: (inputValue?: string) => void
  onCancel: () => void
}

/** Small centered dialog for rename / confirm actions. */
export function Dialog({
  title, body, confirmLabel = 'Save', cancelLabel = 'Cancel', danger,
  inputInitial, inputPlaceholder, onConfirm, onCancel,
}: DialogProps) {
  const [value, setValue] = useState(inputInitial ?? '')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
      if (e.key === 'Enter' && inputInitial !== undefined) onConfirm(value)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, onConfirm, value, inputInitial])

  return (
    <div className="dialog" onClick={onCancel}>
      <div className="dialog-card" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {body && <p>{body}</p>}
        {inputInitial !== undefined && (
          <input
            className="dialog-input"
            value={value}
            placeholder={inputPlaceholder}
            autoFocus
            onChange={(e) => setValue(e.target.value)}
          />
        )}
        <div className="dialog-actions">
          <button className="d-plain" onClick={onCancel}>{cancelLabel}</button>
          <button className="d-primary" onClick={() => onConfirm(value)}>{confirmLabel}</button>
        </div>
        {danger && <style>{`.d-primary{background:#b3473f !important;color:#fff !important;}`}</style>}
      </div>
    </div>
  )
}
