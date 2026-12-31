'use client'

// Jordan, Dec 19 #55: every listing has its own web link,
// https://www.palmeraexp.com/l/<listing id>. With the app installed the link
// opens the listing in the app (Universal Links / App Links, see
// public/.well-known). Without it, this page shows the listing and sends the
// visitor to their store.
import { useEffect, useState, type ReactNode } from 'react'
import { useParams } from 'next/navigation'
import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase'

const APP_STORE = 'https://apps.apple.com/app/palmera/id6784757513'
const PLAY = 'https://play.google.com/store/apps/details?id=com.palmeraexp.app'

type Listing = { womenOnly?: boolean; minAge?: number; title: string; titleFr?: string; city?: string; image?: string; location?: string }

function platform(): 'ios' | 'android' | 'other' {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent || ''
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'other'
}

/** `children`: the business's reviews, read on the server. */
export default function ListingLink({ children }: { children?: ReactNode }) {
  const params = useParams<{ id: string }>()
  const id = String(params?.id || '')
  const [listing, setListing] = useState<Listing | null>(null)
  const [missing, setMissing] = useState(false)
  const [fr, setFr] = useState(true)

  useEffect(() => {
    setFr(!/^en/i.test(navigator.language || ''))
    if (!id) return
    getDoc(doc(db, 'experiences', id)).then((s) => {
      if (!s.exists()) { setMissing(true); return }
      const d = s.data() as Record<string, unknown>
      const pics = (d.gallery || d.images || d.photos) as string[] | undefined
      setListing({
        womenOnly: d.womenOnly === true, minAge: Number(d.minAge) > 0 ? Number(d.minAge) : undefined,
        title: String(d.title || 'Palmera'), titleFr: d.titleFr ? String(d.titleFr) : undefined,
        city: d.city ? String(d.city) : undefined,
        location: d.locationName ? String(d.locationName) : (d.location ? String(d.location) : undefined),
        image: (Array.isArray(pics) && pics[0]) || (d.img as string) || (d.image as string) || (d.imageUrl as string) || undefined,
      })
    }).catch(() => setMissing(true))
  }, [id])

  // Dec 21 #84: remember this listing for the app's first launch (deferred
  // deep link), so installing from the store still opens it.
  useEffect(() => {
    if (!id) return
    fetch('https://us-central1-palmera-platform.cloudfunctions.net/deferredLink', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ listingId: id }),
    }).catch(() => {})
  }, [id])

  // Try the app first; still here after a moment means it isn't installed.
  useEffect(() => {
    const p = platform()
    if (!id || p === 'other') return
    const store = p === 'ios' ? APP_STORE : PLAY
    const t = setTimeout(() => { if (!document.hidden) window.location.href = store }, 1800)
    if (p === 'android') {
      window.location.href = `intent://l/${encodeURIComponent(id)}#Intent;scheme=palmera;package=com.palmeraexp.app;S.browser_fallback_url=${encodeURIComponent(PLAY)};end`
    } else {
      window.location.href = `palmera://l/${encodeURIComponent(id)}`
    }
    return () => clearTimeout(t)
  }, [id])

  const openApp = () => {
    const p = platform()
    if (p === 'android') {
      window.location.href = `intent://l/${encodeURIComponent(id)}#Intent;scheme=palmera;package=com.palmeraexp.app;S.browser_fallback_url=${encodeURIComponent(PLAY)};end`
    } else {
      window.location.href = `palmera://l/${encodeURIComponent(id)}`
      setTimeout(() => { if (!document.hidden) window.location.href = APP_STORE }, 1500)
    }
  }

  const btn: React.CSSProperties = { display: 'block', textAlign: 'center', padding: '14px 18px', borderRadius: 10, fontWeight: 600, fontFamily: 'var(--font-sans)', textDecoration: 'none', fontSize: 15 }
  return (
    <main style={{ minHeight: '100vh', background: '#14244C', color: '#F5E8D2', display: 'flex', justifyContent: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 420 }}>
        <p style={{ fontFamily: 'var(--font-mono), monospace', letterSpacing: '0.18em', fontSize: 12, color: '#BB9332', margin: '12px 0 18px' }}>PALMERA</p>
        {listing?.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={listing.image} alt="" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 12 }} />
        )}
        <h1 style={{ fontSize: 28, lineHeight: 1.2, margin: '18px 0 6px', fontFamily: 'var(--font-serif), serif' }}>
          {missing ? (fr ? 'Annonce introuvable' : 'Listing not found') : ((fr && listing?.titleFr) || listing?.title || '…')}
        </h1>
        {(listing?.womenOnly || listing?.minAge) && (
          <p style={{ display: 'flex', gap: 8, margin: '0 0 10px' }}>
            {listing?.womenOnly && <span style={{ background: '#520F0F', color: '#F5E8D2', fontFamily: 'var(--font-mono), monospace', fontSize: 11, letterSpacing: '0.1em', padding: '4px 9px', borderRadius: 6 }}>{fr ? 'RÉSERVÉ AUX FEMMES' : 'WOMEN ONLY'}</span>}
            {listing?.minAge && <span style={{ border: '1px solid rgba(245,232,210,0.5)', fontFamily: 'var(--font-mono), monospace', fontSize: 11, letterSpacing: '0.1em', padding: '3px 8px', borderRadius: 6 }}>{listing.minAge}+</span>}
          </p>
        )}
        {(listing?.location || listing?.city) && (
          <p style={{ fontFamily: 'var(--font-sans)', color: 'var(--cream-quiet)', margin: 0 }}>{listing?.location || listing?.city}</p>
        )}
        <div style={{ display: 'grid', gap: 10, marginTop: 26 }}>
          {!missing && (
            <button onClick={openApp} style={{ ...btn, border: 'none', background: '#BB9332', color: '#0A1328', cursor: 'pointer' }}>
              {fr ? "Ouvrir dans l'app Palmera" : 'Open in the Palmera app'}
            </button>
          )}
          <a href={APP_STORE} style={{ ...btn, border: '1px solid rgba(245,232,210,0.4)', color: '#F5E8D2' }}>App Store</a>
          <a href={PLAY} style={{ ...btn, border: '1px solid rgba(245,232,210,0.4)', color: '#F5E8D2' }}>Google Play</a>
        </div>
        {children}
      </div>
    </main>
  )
}
