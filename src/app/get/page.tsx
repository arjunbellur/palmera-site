// palmeraexp.com/get: one link to the app. A phone goes straight to its store.
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import PayShell, { payLocale } from '@/components/pay/PayShell'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Palmera' }
const APP_STORE = 'https://apps.apple.com/us/app/palmera-leisure-in-africa/id6784757513'
const PLAY = 'https://play.google.com/store/apps/details?id=com.palmeraexp.app'
const T = {
  fr: { title: 'L’app Palmera', ios: 'Télécharger sur l’App Store', android: 'Disponible sur Google Play' },
  en: { title: 'The Palmera app', ios: 'Download on the App Store', android: 'Get it on Google Play' },
}
export default async function GetTheApp() {
  const ua = (await headers()).get('user-agent') || ''
  if (/iPhone|iPad|iPod/i.test(ua)) redirect(APP_STORE)
  if (/Android/i.test(ua)) redirect(PLAY)
  const s = T[await payLocale()]
  return (
    <PayShell>
      <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(1.5rem, 6vw, 2rem)', fontWeight: 500, lineHeight: 1.15, margin: 0 }}>{s.title}</h1>
      {[[s.ios, APP_STORE], [s.android, PLAY]].map(([label, href]) => (
        <a key={href} href={href} style={{ display: 'block', textAlign: 'center', background: '#14244C', color: '#F5E8D2', borderRadius: '0.625rem', padding: '0.875rem 1rem', textDecoration: 'none', fontWeight: 600 }}>{label}</a>
      ))}
    </PayShell>
  )
}
