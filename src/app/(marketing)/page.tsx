import { getLocale, getTranslations } from 'next-intl/server'
import { getWebEvents } from '@/lib/web-events'
import Events from '@/components/Events'
import { getNewBusinesses } from '@/lib/new-businesses'
import NewOnPalmera from '@/components/NewOnPalmera'
import { getPlaceCounts } from '@/lib/place-counts'
import NavbarWrapper from '@/components/NavbarWrapper'
import BackgroundController from '@/components/BackgroundController'
import Hero from '@/components/Hero'
import BaseSection from '@/components/BaseSection'
import Destinations from '@/components/Destinations'
import Services from '@/components/Services'
import PhoneScene from '@/components/PhoneScene'
import Footer from '@/components/Footer'

export default async function Home() {
  const t = await getTranslations()
  const [placeCounts, events, fresh, locale] = await Promise.all([getPlaceCounts(), getWebEvents(), getNewBusinesses(), getLocale()])

  const navMessages = {
    // In the menu only while there is an event to show.
    ...(events.length ? { events: t('nav.events') } : {}),
    learn: t('nav.learn'),
    location: t('nav.location'),
    experience: t('nav.experience'),
    app: t('nav.app'),
    signup: t('nav.signup'),
    partners: t('nav.partners'),
    earlyAccess: t('nav.earlyAccess'),
  }

  return (
    <main>
      <BackgroundController />
      <NavbarWrapper messages={navMessages} />
      <Hero />
      <Events events={events} locale={locale === 'en' ? 'en' : 'fr'} />
      <NewOnPalmera businesses={fresh} locale={locale === 'en' ? 'en' : 'fr'} />
      <BaseSection />
      <Destinations counts={placeCounts} />
      <Services />
      <PhoneScene />
      <Footer />
    </main>
  )
}
