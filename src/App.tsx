import { useEffect, useState } from 'react'
import { LibraryPage } from './pages/LibraryPage'
import { ReaderPage } from './pages/ReaderPage'
import { DiscoverPage } from './pages/DiscoverPage'
import { THEMES, useSettings } from './state/settings'

/** Hash routing keeps GitHub Pages (no server rewrites) happy. */
function parseHash(): { page: 'library' } | { page: 'reader'; bookId: string } | { page: 'discover' } {
  const h = window.location.hash.replace(/^#\/?/, '')
  if (h === 'discover') return { page: 'discover' }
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
    // OS chrome (Android toolbar/status bar, iOS 15+ Safari tab tint) follows
    // the reading theme — works installed and in-browser on both platforms
    const theme = THEMES.find((t) => t.id === settings.theme)
    if (theme) {
      const metas = document.querySelectorAll('meta[name="theme-color"]')
      metas.forEach((m) => m.setAttribute('content', theme.swatch))
    }
  }, [settings.theme])

  if (route.page === 'reader') {
    return <ReaderPage key={route.bookId} bookId={route.bookId} onExit={() => { window.location.hash = '' }} />
  }
  if (route.page === 'discover') {
    return (
      <DiscoverPage
        onBack={() => { window.location.hash = '' }}
        onOpenBook={(id) => { window.location.hash = `#/book/${id}` }}
      />
    )
  }
  return (
    <LibraryPage
      onOpenBook={(id) => { window.location.hash = `#/book/${id}` }}
      onOpenDiscover={() => { window.location.hash = '#/discover' }}
    />
  )
}
