import { useEffect, type ReactNode } from 'react'
import { IconClose } from './Icons'

interface SheetProps {
  title: string
  onClose: () => void
  children: ReactNode
}

/** Kobo-style bottom sheet. */
export function Sheet({ title, onClose, children }: SheetProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label={title}>
        <div className="sheet-grab" />
        <div className="sheet-title">
          <span>{title}</span>
          <button className="sheet-close" onClick={onClose} aria-label="Close">
            <IconClose size={20} />
          </button>
        </div>
        <div className="sheet-scroll">{children}</div>
      </div>
    </>
  )
}
