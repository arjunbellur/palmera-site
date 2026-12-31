// What guests said about a business, on its public pages (Jordan, 72): the
// average, this listing's guest photos, then each review with its event and
// date. Draws nothing when there are no reviews.
import { reviewsForListing, type PublicReview } from '@/lib/public-reviews'

const T = {
  fr: { reviews: 'Avis', photos: 'Photos des clients', all: 'Tous les avis', out: 'sur 5', open: 'Ouvrir la photo' },
  en: { reviews: 'Reviews', photos: 'Guest photos', all: 'All reviews', out: 'out of 5', open: 'Open the photo' },
}
const FIRST = 6
const sans: React.CSSProperties = { fontFamily: 'var(--font-sans)', color: '#F5E8D2', margin: 0 }
const quiet: React.CSSProperties = { ...sans, color: '#DACAB3', fontSize: '0.875rem', lineHeight: 1.45 }

function Photos({ media, size, label }: { media: PublicReview['media']; size: string; label: string }) {
  return (
    <div style={{ display: 'flex', gap: '0.5rem', overflowX: 'auto', marginTop: '0.75rem' }}>
      {media.map((m) => m.video
        ? <video key={m.url} src={m.url} controls muted playsInline preload="metadata" style={{ width: size, height: size, flexShrink: 0, objectFit: 'cover', borderRadius: '0.5rem', background: '#0A1328' }} />
        : <a key={m.url} href={m.url} target="_blank" rel="noopener noreferrer" aria-label={label} style={{ flexShrink: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.url} alt="" loading="lazy" style={{ display: 'block', width: size, height: size, objectFit: 'cover', borderRadius: '0.5rem' }} />
          </a>)}
    </div>
  )
}

export default async function BusinessReviews({ listingId, locale }: { listingId: string; locale: 'fr' | 'en' }) {
  const data = await reviewsForListing(listingId)
  if (!data || data.count === 0) return null
  const s = T[locale]
  const day = new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' })
  const average = new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(data.average)
  const here = data.reviews.filter((r) => r.experienceId === listingId).flatMap((r) => r.media).filter((m, i, all) => all.findIndex((x) => x.url === m.url) === i)
  const row = (r: PublicReview) => (
    <li key={r.id} style={{ padding: '1rem 0', borderTop: '1px solid rgba(245,232,210,0.16)' }}>
      <p style={{ ...sans, fontSize: '1rem', lineHeight: 1.4 }}>
        <span role="img" aria-label={`${r.stars} ${s.out}`} style={{ color: '#BB9332', letterSpacing: '0.08em' }}>{'★'.repeat(Math.round(r.stars))}<span style={{ opacity: 0.35 }}>{'★'.repeat(5 - Math.round(r.stars))}</span></span>
        {r.name && <span style={{ marginLeft: '0.625rem' }}>{r.name}</span>}
      </p>
      {(r.event || r.date) && <p style={{ ...quiet, marginTop: '0.25rem' }}>{[r.event, r.date && day.format(new Date(r.date))].filter(Boolean).join(' · ')}</p>}
      {r.text && <p style={{ ...sans, fontSize: '1rem', lineHeight: 1.5, marginTop: '0.5rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.text}</p>}
      {r.media.length > 0 && <Photos media={r.media} size="5rem" label={s.open} />}
    </li>
  )
  const list: React.CSSProperties = { listStyle: 'none', padding: 0, margin: 0 }
  const heading: React.CSSProperties = { ...sans, fontSize: '1.25rem', fontWeight: 600 }
  return (
    <section style={{ marginTop: 'var(--space-lg)', maxWidth: '44rem', minWidth: 0 }}>
      {here.length > 0 && <div style={{ marginBottom: '2rem' }}><h2 style={heading}>{s.photos}</h2><Photos media={here} size="9rem" label={s.open} /></div>}
      <h2 style={{ ...heading, marginBottom: '1rem' }}>{s.reviews} <span style={{ fontWeight: 400, color: '#DACAB3' }}><span style={{ color: '#BB9332' }}>★</span> {average} ({data.count})</span></h2>
      <ul style={list}>{data.reviews.slice(0, FIRST).map(row)}</ul>
      {data.count > FIRST && (
        <details>
          <summary style={{ ...sans, cursor: 'pointer', padding: '1rem 0', borderTop: '1px solid rgba(245,232,210,0.16)' }}>{s.all}</summary>
          <ul style={list}>{data.reviews.slice(FIRST).map(row)}</ul>
        </details>
      )}
    </section>
  )
}
