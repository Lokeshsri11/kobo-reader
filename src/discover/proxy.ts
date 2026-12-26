/**
 * Optional download proxy (Cloudflare Worker — see /proxy).
 *
 * Public-domain file hosts (gutenberg.org, archive.org download nodes) do
 * not send CORS headers, so a static site cannot fetch their books. When the
 * app is built with VITE_PROXY_BASE (e.g. https://x.workers.dev/?url=), all
 * catalog downloads are routed through that worker, which allowlists only
 * public-domain book hosts. Without it, CORS-blocked sources degrade to
 * link-only cards.
 */
const PROXY_BASE: string = import.meta.env.VITE_PROXY_BASE ?? ''

export function hasProxy(): boolean {
  return PROXY_BASE.length > 0
}

/** Route a book-file URL through the proxy when one is configured. */
export function viaProxy(url: string): string {
  if (!PROXY_BASE) return url
  return `${PROXY_BASE}${encodeURIComponent(url)}`
}
