/**
 * kobo-reader-downloads
 *
 * A minimal, allowlisted download proxy for the Kobo Reader PWA.
 * Public-domain book hosts (Project Gutenberg, Internet Archive,
 * Google Books) serve files without CORS headers, which blocks browser
 * fetches from a static site. This worker forwards those file requests and
 * adds the header — ONLY for the public-domain hosts below, and only for
 * GET requests that look like book files.
 *
 * Free tier: 100k requests/day on Cloudflare Workers.
 */

const ALLOWED_HOSTS = [
  /^www\.gutenberg\.org$/,
  /^gutenberg\.org$/,
  /^archive\.org$/,
  // IA download nodes: dn790003.ca.archive.org, ia801409.us.archive.org, …
  /^[a-z0-9-]+\.(us|ca|eu|asia)\.archive\.org$/,
  /^books\.google\.com$/,
  /^books\.googleusercontent\.com$/,
]

// gutenberg file urls end in .epub3 / .epub3.images / .pdf / .pdf.images etc.
const BOOK_FILE = /\.(epub3?|pdf|mobi|azw3?|txt|images)(\?.*)?$/i

function corsHeaders(contentType) {
  const h = new Headers()
  h.set('Access-Control-Allow-Origin', '*')
  h.set('Access-Control-Expose-Headers', 'Content-Length, Content-Type')
  if (contentType) h.set('Content-Type', contentType)
  return h
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET',
          'Access-Control-Max-Age': '86400',
        },
      })
    }
    if (request.method !== 'GET') {
      return new Response('method not allowed', { status: 405 })
    }

    const url = new URL(request.url)
    const targetParam = url.searchParams.get('url')
    if (!targetParam) {
      return new Response('usage: ?url=<book-file-url>', { status: 400 })
    }

    let target
    try {
      target = new URL(targetParam)
    } catch {
      return new Response('invalid url', { status: 400 })
    }
    if (target.protocol !== 'https:') {
      return new Response('https only', { status: 400 })
    }
    if (!ALLOWED_HOSTS.some((re) => re.test(target.hostname))) {
      return new Response('host not allowed', { status: 403 })
    }
    if (!BOOK_FILE.test(target.pathname)) {
      return new Response('only book files are proxied', { status: 403 })
    }

    // public-domain files never change — reuse a cached copy when we have one
    const cache = caches.default
    const cacheKey = new Request(target.toString(), { method: 'GET' })
    const cached = await cache.match(cacheKey)
    if (cached) {
      const headers = corsHeaders(cached.headers.get('Content-Type'))
      headers.set('X-Proxy-Cache', 'hit')
      headers.set('Content-Length', cached.headers.get('Content-Length') ?? '')
      return new Response(cached.body, { status: 200, headers })
    }

    const upstream = await fetch(target.toString(), {
      redirect: 'follow',
      signal: AbortSignal.timeout(60_000),
    })
    if (!upstream.ok) {
      return new Response(`upstream ${upstream.status}`, { status: 502 })
    }

    const body = await upstream.arrayBuffer()
    const contentType = upstream.headers.get('Content-Type') ?? 'application/octet-stream'
    const response = new Response(body, { status: 200, headers: corsHeaders(contentType) })
    response.headers.set('Content-Length', String(body.byteLength))

    // cache for a day (cache API needs a Response with a real URL)
    const toCache = new Response(body.slice(0), {
      status: 200,
      headers: { 'Content-Type': contentType, 'Content-Length': String(body.byteLength), 'Cache-Control': 'max-age=86400' },
    })
    await cache.put(cacheKey, toCache)

    return response
  },
}
