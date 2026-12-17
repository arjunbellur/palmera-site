import type { Metadata } from 'next'
import './globals.css'
import Preloader from '@/components/Preloader'
import SmoothScroll from '@/components/SmoothScroll'
import Analytics from '@/components/Analytics'
import CookieBanner from '@/components/CookieBanner'

export const metadata: Metadata = {
  title: 'The Palmera Experience',
  description: 'Ease into a space where plans feel lighter and moments feel shared.',
  openGraph: {
    title: 'The Palmera Experience',
    description: 'Ease into a space where plans feel lighter and moments feel shared.',
    type: 'website',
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
        <link href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wght,ROND@6..144,300..800,0..100&display=swap" rel="stylesheet" />
        <link rel="shortcut icon" href="/images/favicon.png" type="image/x-icon" />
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
