'use client'
// Drop a pin instead of pasting a Google Maps link (Eric, Dec 4, item 15:
// venues like Basilic and Copacabana have no clean link). Search a place or
// tap the map; the pin can be dragged. The editor stores the coordinates as
// the listing's `lat` / `lng` (the apps' map pin) and writes a Google Maps
// link from them so guests can still open directions.
//
// Map: Leaflet on OpenStreetMap tiles. Search: OpenStreetMap's Nominatim
// (free, no key; one request per search, never per keystroke).
import { useEffect, useRef, useState } from 'react'
import type { Map as LeafletMap, Marker } from 'leaflet'
import 'leaflet/dist/leaflet.css'

const STR = {
  fr: {
    search: 'Chercher un lieu', searchPh: 'Nom du lieu, quartier, rue…', go: 'Chercher', searching: 'Recherche…',
    none: 'Aucun résultat. Essayez un autre nom, ou touchez directement la carte.', failed: 'La recherche n’a pas répondu. Touchez la carte pour placer le repère.',
    tap: 'Touchez la carte pour placer le repère, puis faites-le glisser pour l’ajuster.', pinned: 'Repère placé', clear: 'Retirer le repère',
  },
  en: {
    search: 'Search a place', searchPh: 'Place name, neighbourhood, street…', go: 'Search', searching: 'Searching…',
    none: 'No results. Try another name, or tap the map directly.', failed: 'The search did not answer. Tap the map to place the pin.',
    tap: 'Tap the map to place the pin, then drag it to adjust.', pinned: 'Pin placed', clear: 'Remove the pin',
  },
}

/** Where the map opens when there is no pin yet, by market id. */
const CENTERS: Record<string, [number, number]> = {
  dakar: [14.7167, -17.4677], ngor: [14.7497, -17.5153], goree: [14.6672, -17.3986], 'lac-rose': [14.8389, -17.2342],
  saly: [14.4474, -17.0176], ngaparou: [14.4621, -17.0553], 'pointe-sarene': [14.2833, -16.9167], 'saint-louis': [16.0326, -16.4818],
  lampoul: [15.4189, -16.6861], 'sine-saloum': [13.8333, -16.5],
}
const SENEGAL: [number, number] = [14.5, -16.5]

interface Hit { display_name: string; lat: string; lon: string }

export default function MapPinPicker({ lat, lng, city, locale, onPick }: {
  lat: number | null; lng: number | null; city?: string; locale: 'fr' | 'en'
  /** null = the pin was removed. */
  onPick: (pin: { lat: number; lng: number } | null) => void
}) {
  const T = STR[locale]
  const holder = useRef<HTMLDivElement>(null)
  const map = useRef<LeafletMap | null>(null)
  const marker = useRef<Marker | null>(null)
  const place = useRef<(la: number, ln: number, zoom?: number) => void>(() => {})
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [state, setState] = useState<'idle' | 'busy' | 'none' | 'failed'>('idle')

  useEffect(() => {
    let dead = false
    ;(async () => {
      const L = (await import('leaflet')).default
      if (dead || !holder.current || map.current) return
      const start: [number, number] = lat != null && lng != null ? [lat, lng] : (CENTERS[(city || '').toLowerCase()] ?? SENEGAL)
      const m = L.map(holder.current, { center: start, zoom: lat != null ? 16 : city && CENTERS[city.toLowerCase()] ? 13 : 7, scrollWheelZoom: false })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m)
      // A drawn pin: Leaflet's default marker images do not survive bundling.
      const icon = L.divIcon({ className: '', iconSize: [28, 38], iconAnchor: [14, 38],
        html: '<svg width="28" height="38" viewBox="0 0 28 38" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M14 0C6.3 0 0 6.2 0 13.8 0 24.2 14 38 14 38s14-13.8 14-24.2C28 6.2 21.7 0 14 0z" fill="#9e763b" stroke="#fff" stroke-width="1.5"/><circle cx="14" cy="14" r="5" fill="#fff"/></svg>' })
      place.current = (la, ln, zoom) => {
        if (marker.current) marker.current.setLatLng([la, ln])
        else {
          marker.current = L.marker([la, ln], { icon, draggable: true, keyboard: true }).addTo(m)
          marker.current.on('dragend', () => { const p = marker.current!.getLatLng(); onPickRef.current({ lat: p.lat, lng: p.lng }) })
        }
        if (zoom) m.setView([la, ln], zoom)
      }
      if (lat != null && lng != null) place.current(lat, lng)
      m.on('click', (e) => { place.current(e.latlng.lat, e.latlng.lng); onPickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }) })
      map.current = m
      // The editor is a modal that animates in: measure again once it has settled.
      setTimeout(() => m.invalidateSize(), 250)
    })()
    return () => { dead = true; map.current?.remove(); map.current = null; marker.current = null }
    // The map is created once; later pin changes go through `place`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const search = async () => {
    const term = q.trim()
    if (term.length < 3 || state === 'busy') return
    setState('busy'); setHits([])
    try {
      const c = map.current?.getCenter()
      const box = c ? `&viewbox=${(c.lng - 1.5).toFixed(3)},${(c.lat + 1.5).toFixed(3)},${(c.lng + 1.5).toFixed(3)},${(c.lat - 1.5).toFixed(3)}` : ''
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=${locale}&q=${encodeURIComponent(term)}${box}`)
      const rows = (await res.json()) as Hit[]
      setHits(Array.isArray(rows) ? rows : [])
      setState(Array.isArray(rows) && rows.length ? 'idle' : 'none')
    } catch { setState('failed') }
  }
  const choose = (h: Hit) => {
    const la = parseFloat(h.lat), ln = parseFloat(h.lon)
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return
    place.current(la, ln, 17); setHits([]); onPick({ lat: la, lng: ln })
  }
  const clear = () => { marker.current?.remove(); marker.current = null; onPick(null) }

  const input: React.CSSProperties = { flex: 1, minWidth: 0, background: 'var(--db-bg-input)', border: '1px solid var(--db-border-subtle)', borderRadius: '0.375rem', padding: '0.625rem 0.75rem', color: 'var(--db-text)', fontFamily: 'var(--font-sans)', fontSize: '0.875rem' }
  const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text-muted)', lineHeight: 1.5, margin: '0.5rem 0 0' }
  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); search() }} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
        <input aria-label={T.search} placeholder={T.searchPh} value={q} onChange={(e) => setQ(e.target.value)} style={input} />
        <button type="submit" disabled={q.trim().length < 3 || state === 'busy'}
          style={{ padding: '0.625rem 1rem', borderRadius: '0.375rem', border: '1px solid var(--db-border-gold)', background: 'transparent', color: 'var(--db-gold)', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', cursor: 'pointer', opacity: q.trim().length < 3 ? 0.5 : 1 }}>
          {state === 'busy' ? T.searching : T.go}
        </button>
      </form>
      {hits.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '0 0 0.5rem', padding: 0, border: '1px solid var(--db-border-subtle)', borderRadius: '0.375rem', overflow: 'hidden' }}>
          {hits.map((h, i) => (
            <li key={`${h.lat},${h.lon},${i}`} style={{ borderTop: i ? '1px solid var(--db-border-subtle)' : 'none' }}>
              <button type="button" onClick={() => choose(h)}
                style={{ width: '100%', textAlign: 'left', padding: '0.625rem 0.75rem', background: 'transparent', border: 'none', color: 'var(--db-text)', fontFamily: 'var(--font-sans)', fontSize: '0.8125rem', lineHeight: 1.4, cursor: 'pointer' }}>
                {h.display_name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {state === 'none' && <p role="status" style={small}>{T.none}</p>}
      {state === 'failed' && <p role="alert" style={{ ...small, color: 'var(--db-alert)' }}>{T.failed}</p>}
      <div ref={holder} style={{ height: '18rem', borderRadius: '0.5rem', border: '1px solid var(--db-border-subtle)', overflow: 'hidden', zIndex: 0, position: 'relative' }} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
        <p role="status" style={small}>
          {lat != null && lng != null ? `✓ ${T.pinned} · ${lat.toFixed(5)}, ${lng.toFixed(5)}` : T.tap}
        </p>
        {lat != null && lng != null && (
          <button type="button" onClick={clear} style={{ background: 'transparent', border: 'none', padding: '0.5rem 0', color: 'var(--db-text-faint)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', textDecoration: 'underline', cursor: 'pointer' }}>{T.clear}</button>
        )}
      </div>
    </div>
  )
}
