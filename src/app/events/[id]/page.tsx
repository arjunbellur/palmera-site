// The link a business shares for its event: palmeraexp.com/events/la-base
// (its next one) or /events/<listing id>. Opens on the event, never on the
// top of the home page (Jordan, Dec 21 #55).
import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale } from 'next-intl/server'
import { redirect } from 'next/navigation'
import { EventCard } from '@/components/Events'
import { EventCheckout } from '@/components/pay/PayUi'
import { refundTerms } from '@/lib/web-pay'
import { eventCheckout, mobileMoneyLive } from '@/lib/web-pay-server'
import { Suspense, cache } from 'react'
import BusinessReviews from '@/components/BusinessReviews'
import { findWebEvent, readWebEvents } from '@/lib/web-events'

const getWebEvents = cache(readWebEvents) // once per visit
type Props = { params: Promise<{ id: string }> }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const e = findWebEvent(await getWebEvents(), decodeURIComponent((await params).id))
  const title = e ? ((await getLocale()) !== 'en' && e.titleFr) || e.title : ''
  return e ? { title: `${title} · Palmera`, openGraph: { title, description: [e.business, e.place].filter(Boolean).join(' · '), ...(e.photo || e.image ? { images: [e.photo || e.image] } : {}) } } : {}
}
export default async function EventPage({ params }: Props) {
  const e = findWebEvent(await getWebEvents(), decodeURIComponent((await params).id))
  if (!e) redirect('/')
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr'
  const [pay, mobile] = await Promise.all([eventCheckout(e.id), mobileMoneyLive()])
  return (
    <main style={{ minHeight: '100svh', background: '#14244C', padding: 'clamp(1.25rem, 4vw, 2.5rem) 0 var(--section-y)' }}>
      <div className="site-container">
        <Link href="/" style={{ display: 'inline-block', fontFamily: 'var(--font-display)', textTransform: 'uppercase', fontSize: '1.5rem', letterSpacing: '0.02em', color: '#F5E8D2', textDecoration: 'none', marginBottom: 'var(--space-lg)' }}>Palmera</Link>
        <EventCard e={e} locale={locale} first checkout={pay && pay.groups.length > 0 ? <EventCheckout mobile={mobile} experienceId={e.id} business={e.business} groups={pay.groups} base={pay.base} perPerson={pay.perPerson} minAge={pay.minAge} plan={e.plan} terms={refundTerms(pay.tier, locale === 'fr')} locale={locale} /> : undefined} />
        <Suspense fallback={null}><BusinessReviews listingId={e.id} locale={locale} /></Suspense>
      </div>
    </main>
  )
}
