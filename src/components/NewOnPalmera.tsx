// "New on Palmera" on the home page. Hidden when nobody is in the list.
import type { NewBusiness } from '@/lib/new-businesses'

const T = {
  fr: { title: 'Nouveau sur Palmera', open: 'Découvrir', n: (n: number) => `${n} expérience${n > 1 ? 's' : ''}` },
  en: { title: 'New on Palmera', open: 'Discover', n: (n: number) => `${n} experience${n > 1 ? 's' : ''}` },
}

export default function NewOnPalmera({ businesses, locale }: { businesses: NewBusiness[]; locale: 'fr' | 'en' }) {
  if (!businesses.length) return null
  const s = T[locale]
  return (
    <section id="new" style={{ position: 'relative', background: '#F5E8D2', padding: 'var(--section-y) 0' }}>
      <div className="site-container">
        <h2 style={{ fontFamily: 'var(--font-display)', fontWeight: 400, textTransform: 'uppercase', letterSpacing: '0.01em', lineHeight: 1, fontSize: 'clamp(2.25rem, 6.5vw, 5rem)', color: '#14244C', margin: '0 0 var(--space-lg)', textWrap: 'balance' }}>{s.title}</h2>
        <ul className="web-new">
          {businesses.map((b) => (
            <li key={b.id}>
              <a href={`/l/${b.open}`} style={{ display: 'block', color: '#0A1328', textDecoration: 'none' }}>
                <span style={{ display: 'block', position: 'relative', aspectRatio: '4 / 3', borderRadius: 'var(--radius-tile)', background: '#14244C' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {b.image && <img src={b.image} alt="" loading="lazy" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} />}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {b.logo && <img src={b.logo} alt="" loading="lazy" style={{ position: 'absolute', left: '1rem', bottom: '-1.25rem', width: '3.75rem', height: '3.75rem', objectFit: 'cover', borderRadius: '50%', border: '3px solid #F5E8D2', background: '#fff' }} />}
                </span>
                <strong style={{ display: 'block', fontFamily: 'var(--font-serif)', fontSize: '1.5rem', fontWeight: 500, lineHeight: 1.15, marginTop: b.logo ? '1.875rem' : '1rem' }}>{b.name}</strong>
                <span style={{ display: 'block', fontFamily: 'var(--font-sans)', fontSize: '1rem', lineHeight: 1.5, color: '#4A4A48', marginTop: '0.25rem' }}>{[b.category[locale], b.city].filter(Boolean).join(' · ')}<br />{s.n(b.listings)}</span>
                <span style={{ display: 'inline-block', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', letterSpacing: '0.1em', textTransform: 'uppercase', background: '#14244C', color: '#F5E8D2', padding: '0.75rem 1.125rem', borderRadius: '0.375rem', marginTop: '0.875rem' }}>{s.open}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
