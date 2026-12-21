import { useEffect, useState } from 'react'
import { LibraryPage } from './pages/LibraryPage'
import { ReaderPage } from './pages/ReaderPage'
import { useSettings } from './state/settings'

/** Hash routing keeps GitHub Pages (no server rewrites) happy. */
function parseHash(): { page: 'library' } | { page: 'reader'; bookId: string } {
  const h = window.location.hash.replace(/^#\/?/, '')
  const m = h.match(/^book\/([\w-]+)$/)
  return m ? { page: 'reader', bookId: m[1] } : { page: 'library' }
}

export default function App() {
  const [route, setRoute] = useState(parseHash)
  const [settings] = useSettings()

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // apply theme to <html> so sheets + reader share tokens
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  return route.page === 'reader' ? (
    <ReaderPage key={route.bookId} bookId={route.bookId} onExit={() => { window.location.hash = '' }} />
  ) : (
    <LibraryPage onOpenBook={(id) => { window.location.hash = `#/book/${id}` }} />
  )
}
