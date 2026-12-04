// Turning a place into coordinates (server-only).
//
// The apps put a listing on the map from its numeric `lat` / `lng` and never
// read `mapsLink` (checked in iOS 1.81 and Android 3.18, Dec 2026). So a
// listing whose link carries no coordinates is simply not on the map:
//   - a short link (maps.app.goo.gl/…) hides them behind a redirect;
//   - a search link (…/maps/search/?api=1&query=Some+Place) has none at all.
// `resolveMapsLink` follows a Google short link to the coordinates behind it.
// `findPlace` looks a name up on OpenStreetMap and returns candidates for a
// person to choose from: a guessed pin is worse than no pin.
import { parseMapsLink } from '@/lib/maps-link'

const GOOGLE_MAPS_HOST = /^(maps\.app\.goo\.gl|goo\.gl|maps\.google\.[a-z.]+|(www\.)?google\.[a-z.]+)$/i

/** Coordinates for a Google Maps link, following short-link redirects. Only
 *  Google Maps hosts are ever contacted, and no page body is downloaded. */
export async function resolveMapsLink(raw: string): Promise<{ lat: number; lng: number } | null> {
  let url: URL
  try { url = new URL(String(raw).trim()) } catch { return null }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    for (let hop = 0; hop < 5; hop++) {
      const here = parseMapsLink(url.href)
      if (here) return here
      if (url.protocol !== 'https:' || !GOOGLE_MAPS_HOST.test(url.hostname)) return null
      const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; PalmeraDashboard/1.0)' } })
      await res.body?.cancel().catch(() => {})
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!next) return null
      url = new URL(next, url)
    }
    return parseMapsLink(url.href)
  } catch { return null } finally { clearTimeout(timer) }
}

export interface Place { name: string; lat: number; lng: number }

/** Up to five places matching a name, nearest the given point first when one is given. */
export async function findPlace(query: string, near?: { lat: number; lng: number } | null, lang: 'fr' | 'en' = 'fr'): Promise<Place[]> {
  const q = String(query ?? '').trim().slice(0, 200)
  if (q.length < 3) return []
  const box = near ? `&viewbox=${(near.lng - 1.5).toFixed(3)},${(near.lat + 1.5).toFixed(3)},${(near.lng + 1.5).toFixed(3)},${(near.lat - 1.5).toFixed(3)}` : ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=${lang}&q=${encodeURIComponent(q)}${box}`,
      { signal: ctrl.signal, headers: { 'user-agent': 'PalmeraDashboard/1.0', accept: 'application/json' } })
    if (!res.ok) return []
    const rows = (await res.json()) as { display_name?: string; lat?: string; lon?: string }[]
    return (Array.isArray(rows) ? rows : []).map((r) => ({ name: String(r.display_name || ''), lat: parseFloat(String(r.lat)), lng: parseFloat(String(r.lon)) }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
  } catch { return [] } finally { clearTimeout(timer) }
}
