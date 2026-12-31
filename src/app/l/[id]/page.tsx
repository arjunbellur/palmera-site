// A listing's own web link (see ListingLink), with its business's reviews
// under it. The reviews load after the page, so opening the app never waits.
import { Suspense } from 'react'
import { getLocale } from 'next-intl/server'
import BusinessReviews from '@/components/BusinessReviews'
import ListingLink from './ListingLink'

export default async function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, locale] = await Promise.all([params, getLocale()])
  return <ListingLink><Suspense fallback={null}><BusinessReviews listingId={decodeURIComponent(id)} locale={locale === 'en' ? 'en' : 'fr'} /></Suspense></ListingLink>
}
