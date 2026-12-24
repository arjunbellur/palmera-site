// The frame of the pay pages: Palmera on navy, one cream card.
import { cookies } from 'next/headers'
import LanguageToggle from '@/components/LanguageToggle'

/** French unless the visitor chose English (Dec 23 #87). */
export async function payLocale(): Promise<'fr' | 'en'> { return (await cookies()).get('locale')?.value === 'en' ? 'en' : 'fr' }
export default function PayShell({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ minHeight: '100svh', background: '#14244C', padding: '1.25rem 1rem 4rem' }}>
      <div style={{ maxWidth: '30rem', margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/brand/palmera-palm-192.png" alt="Palmera" width={44} height={44} /><LanguageToggle />
        </div>
        <div style={{ background: '#F5E8D2', color: '#0A1328', borderRadius: '1rem', padding: 'clamp(1.25rem, 5vw, 2rem)', display: 'grid', gap: '1.25rem', fontFamily: 'var(--font-sans)', fontSize: '1rem', lineHeight: 1.45 }}>{children}</div>
      </div>
    </main>
  )
}
