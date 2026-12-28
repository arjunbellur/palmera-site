'use client'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { trackStoreClick } from '@/lib/ga'
import { openCookieBanner } from '@/lib/consent'
import { APP_STORE_URL, PLAY_STORE_URL, StoreBadges } from './AppStoreBadge'
import { SUPPORT_EMAIL } from '@/lib/contact'
export default function Footer() {
  const t = useTranslations('footer')
  const line = '1px solid rgba(10,19,40,0.14)'
  return (
    <footer style={{ background: 'var(--bg-1)', color: 'var(--color-dark)', overflow: 'hidden' }}>
      <div className="site-container ft-top">
        <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 'var(--text-subsection)', fontWeight: 400, letterSpacing: '-0.015em', lineHeight: 1.15, margin: 0, textWrap: 'balance' }}>{t('earlyAccess')}</h2>
        <StoreBadges variant="dark" />
      </div>
      <div aria-hidden style={{ overflow: 'hidden', borderTop: line, borderBottom: line, padding: 'clamp(1.25rem,2.5vw,2.25rem) 0' }}>
        <div className="marquee-track-footer">
          {Array(4).fill(null).map((_, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '2rem', flexShrink: 0, paddingRight: '2rem' }}>
              <span style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(3.25rem, 9vw, 7.5rem)', fontWeight: 400, letterSpacing: '-0.02em', lineHeight: 1.25, whiteSpace: 'nowrap' }}>The Palmera Experience</span>
              <img src="/images/brand/palmera-palm-192.png" alt="" loading="lazy" style={{ height: 'clamp(3.25rem, 6vw, 5rem)', flexShrink: 0 }} onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none' }} />
            </div>
          ))}
        </div>
      </div>
      {/* Legal: the app links to these same /legal/* URLs */}
      <div className="site-container ft-links">
        <div>
          <a href={`mailto:${SUPPORT_EMAIL}`}>Contact</a>
          <Link href="/dashboard">{t('partner')}</Link>
          <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" onClick={() => trackStoreClick('apple', 'footer')}>App Store</a>
          <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" onClick={() => trackStoreClick('google', 'footer')}>Google Play</a>
        </div>
        <div>
          {([['/legal/terms', 'legalTerms'], ['/legal/privacy', 'legalPrivacy'], ['/legal/refunds', 'legalRefunds'], ['/legal/cookies', 'legalCookies'], ['/legal/ai-policy', 'legalAi'], ['/legal/dmca', 'legalDmca']] as const).map(([href, key]) => <Link key={href} href={href}>{t(key)}</Link>)}
          <button type="button" onClick={openCookieBanner}>{t('cookiePrefs')}</button>
        </div>
        <p>{t('copyright')}</p>
      </div>
      <style>{`
        .ft-top { padding-top: clamp(3.5rem,6vw,6rem); padding-bottom: clamp(3rem,5vw,5rem); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1.5rem 2rem; }
        .ft-links { padding-top: clamp(2rem,3vw,3rem); padding-bottom: calc(2rem + env(safe-area-inset-bottom)); display: grid; gap: 0.5rem; font-family: var(--font-sans); font-size: 0.9375rem; }
        .ft-links > div { display: flex; flex-wrap: wrap; gap: 0 1.5rem; }
        .ft-links a, .ft-links button { padding: 0.375rem 0; font: inherit; line-height: 1.5; color: var(--ink-quiet); background: none; border: none; text-decoration: none; text-align: left; cursor: pointer; }
        .ft-links > div:first-child a { color: var(--color-dark); font-weight: 600; }
        .ft-links a:hover, .ft-links button:hover { color: var(--color-dark); text-decoration: underline; text-underline-offset: 3px; }
        .ft-links a:focus-visible, .ft-links button:focus-visible { outline: 2px solid var(--accent-1); outline-offset: 3px; border-radius: 2px; }
        .ft-links p { margin: 1rem 0 0; font-size: 0.875rem; color: var(--ink-quiet); }
        @media (max-width: 760px) { .ft-links { gap: 1.25rem; } .ft-links > div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.25rem 1rem; } }
      `}</style>
    </footer>
  )
}
