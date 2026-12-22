// The link a business shares for its event: palmeraexp.com/events/la-base
// (its next one) or /events/<listing id>. Opens on the event, never on the
// top of the home page (Jordan, Dec 21 #55).
import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale } from 'next-intl/server'
import { redirect } from 'next/navigation'
import { EventCard } from '@/components/Events'
import { findWebEvent, getWebEvents } from '@/lib/web-events'

type Props = { params: Promise<{ id: string }> }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = findWebEvent(await getWebEvents(), decodeURIComponent((await params).id))
  return e ? { title: `${e.title} · Palmera`, openGraph: { title: e.title, description: [e.business, e.place].filter(Boolean).join(' · '), ...(e.image ? { images: [e.image] } : {}) } } : {}
}
export default async function EventPage({ params }: Props) {
  const e = findWebEvent(await getWebEvents(), decodeURIComponent((await params).id))
  if (!e) redirect('/')
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr'
  return (
    <main style={{ minHeight: '100svh', background: '#14244C', padding: 'clamp(1.25rem, 4vw, 2.5rem) 0 var(--section-y)' }}>
      <div className="site-container">
        <Link href="/" style={{ display: 'inline-block', fontFamily: 'var(--font-display)', textTransform: 'uppercase', fontSize: '1.5rem', letterSpacing: '0.02em', color: '#F5E8D2', textDecoration: 'none', marginBottom: 'var(--space-lg)' }}>Palmera</Link>
        <EventCard e={e} locale={locale} first />
      </div>
    </main>
  )
}
