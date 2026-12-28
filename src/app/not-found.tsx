import Link from 'next/link'

// Static, so both languages: there is no request here to read the choice from.
export default function NotFound() {
  return (
    <main style={{ minHeight: '100svh', background: '#14244C', color: '#F5E8D2', display: 'grid', placeContent: 'center', justifyItems: 'center', gap: '1.5rem', padding: '2rem', textAlign: 'center' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/brand/palmera-palm-192.png" alt="" width={64} height={64} style={{ objectFit: 'contain' }} />
      <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 'var(--text-subsection)', fontWeight: 400, lineHeight: 1.2, margin: 0 }}>Page introuvable<br /><span lang="en">Page not found</span></h1>
      <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', minHeight: '3rem', padding: '0 1.5rem', borderRadius: '0.625rem', background: '#F5E8D2', color: '#0A1328', fontFamily: 'var(--font-sans)', fontWeight: 600, textDecoration: 'none' }}>Palmera</Link>
    </main>
  )
}
