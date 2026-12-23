import type { Metadata } from 'next'
import './globals.css'
import Preloader from '@/components/Preloader'
import SmoothScroll from '@/components/SmoothScroll'
import Analytics from '@/components/Analytics'
import CookieBanner from '@/components/CookieBanner'

export const metadata: Metadata = {
  metadataBase: new URL('https://www.palmeraexp.com'),
  title: 'The Palmera Experience',
  description: 'Ease into a space where plans feel lighter and moments feel shared.',
  openGraph: {
    title: 'The Palmera Experience',
    description: 'Ease into a space where plans feel lighter and moments feel shared.',
    type: 'website',
    images: [{ url: '/images/brand/palmera-og.png', width: 1200, height: 630 }],
  },
}

// Static: no request-time reads here. Locale-aware bits live in
// (marketing)/layout.tsx; app surfaces set their own document language.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <meta name="google" content="notranslate" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Anton&family=Instrument+Sans:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500&display=swap" rel="stylesheet" />
        <link rel="icon" type="image/png" sizes="32x32" href="/images/brand/palmera-palm-32.png" />
        <link rel="icon" type="image/png" sizes="192x192" href="/images/brand/palmera-palm-192.png" />
        <link rel="apple-touch-icon" href="/images/brand/palmera-apple-touch.png" />
      </head>
      <body>
        <Preloader />
        <SmoothScroll />
        <Analytics />
        <CookieBanner />
        {children}
      </body>
    </html>
  )
}
