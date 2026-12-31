// Events on the website (Jordan, Dec 21 #55). Everything for sale is visible
// at once; each option opens the app's checkout with it picked. Paying on
// the page itself waits for the payment server (docs/SYNC-STATUS.md).
import type { WebEvent } from '@/lib/web-events'
import TablePlan from '@/components/pay/TablePlan'

const T = {
  fr: { title: 'Événements', book: 'Réserver', free: 'Gratuit', women: 'Réservé aux femmes', none: 'Complet', ended: 'Terminé' },
  en: { title: 'Events', book: 'Book', free: 'Free', women: 'Women only', none: 'Sold out', ended: 'This event has ended' },
}
const mono: React.CSSProperties = { fontFamily: 'var(--font-mono)', fontSize: '0.75rem', letterSpacing: '0.1em', textTransform: 'uppercase' }
const price = (n: number) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} FCFA`

export function EventCard({ e, locale, first = false, checkout }: { e: WebEvent; locale: 'fr' | 'en'; first?: boolean; /** Pay right here, in place of the links to the app. */ checkout?: React.ReactNode }) {
  const s = T[locale]
  const when = new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }).format(new Date(e.start))
  const H = first ? 'h1' : 'h3'
  const payHere = e.payHere === true
  return (
    <article id={`event-${e.id}`} className="web-event">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {(e.photo || e.image) && (
        <picture>
          {e.photoPhone && <source media="(max-width: 760px)" srcSet={e.photoPhone} />}
          <img src={e.photo || e.image} alt="" loading={first ? 'eager' : 'lazy'} className={[e.photo && 'web-own', e.photoPhone && 'web-own-phone'].filter(Boolean).join(' ') || undefined} />
        </picture>
      )}
      <div>
        <p style={{ ...mono, color: '#BB9332', margin: 0 }}>{e.business}</p>
        <H style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(1.75rem, 3.4vw, 2.75rem)', fontWeight: 500, lineHeight: 1.12, color: '#F5E8D2', margin: '0.5rem 0 0.75rem', textWrap: 'balance' }}>{(locale === 'fr' && e.titleFr) || e.title}</H>
        <p style={{ fontFamily: 'var(--font-sans)', color: '#DACAB3', fontSize: '1rem', lineHeight: 1.5, margin: 0 }}>{when}{e.place ? <><br />{e.place}</> : null}</p>
        {(e.womenOnly || e.minAge) && (
          <p style={{ display: 'flex', gap: '0.5rem', margin: '0.875rem 0 0' }}>
            {e.womenOnly && <span style={{ ...mono, background: '#520F0F', color: '#F5E8D2', padding: '0.25rem 0.5rem', borderRadius: '0.375rem' }}>{s.women}</span>}
            {e.minAge && <span style={{ ...mono, border: '1px solid rgba(245,232,210,0.45)', color: '#F5E8D2', padding: '0.1875rem 0.5rem', borderRadius: '0.375rem' }}>{e.minAge}+</span>}
          </p>
        )}
        {!checkout && first && e.plan && !e.ended && <div style={{ marginTop: '1.5rem' }}><TablePlan url={e.plan} locale={locale} light /></div>}
        {checkout ? <div style={{ marginTop: '1.5rem' }}>{checkout}</div> : <ul style={{ listStyle: 'none', padding: 0, margin: '1.5rem 0 0' }}>
          {e.options.length === 0 && <li style={{ ...mono, color: '#DACAB3' }}>{e.ended ? s.ended : s.none}</li>}
          {e.options.map((o) => (
            <li key={o.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem 1rem', padding: '0.75rem 0', borderTop: '1px solid rgba(245,232,210,0.16)' }}>
              <span style={{ flex: 1, minWidth: 0, fontFamily: 'var(--font-sans)', color: '#F5E8D2', fontSize: '1rem', lineHeight: 1.35 }}>{(locale === 'fr' && o.nameFr) || o.name}<span style={{ display: 'block', color: '#DACAB3', fontSize: '0.875rem', fontVariantNumeric: 'tabular-nums' }}>{o.price > 0 ? price(o.price) : s.free}</span></span>
              <a href={payHere ? `/events/${e.id}` : `https://palmera.web.app/e/${e.id}?o=${o.id}&q=1`} aria-label={`${s.book}: ${(locale === 'fr' && o.nameFr) || o.name}`} style={{ ...mono, flexShrink: 0, background: '#BB9332', color: '#0A1328', padding: '0.75rem 1.125rem', borderRadius: '0.375rem', textDecoration: 'none' }}>{s.book}</a>
            </li>
          ))}
        </ul>}
      </div>
    </article>
  )
}

export default function Events({ events, locale }: { events: WebEvent[]; locale: 'fr' | 'en' }) {
  if (events.length === 0) return null
  return (
    <section id="events" style={{ position: 'relative', background: '#14244C', padding: 'var(--section-y) 0' }}>
      <div className="site-container">
        <h2 style={{ fontFamily: 'var(--font-display)', fontWeight: 400, textTransform: 'uppercase', letterSpacing: '0.01em', lineHeight: 1, fontSize: 'clamp(2.75rem, 8vw, 6rem)', color: '#F5E8D2', margin: '0 0 var(--space-lg)' }}>{T[locale].title}</h2>
        <div style={{ display: 'grid', gap: 'var(--space-lg)' }}>{events.map((e) => <EventCard key={e.id} e={e} locale={locale} />)}</div>
      </div>
    </section>
  )
}
