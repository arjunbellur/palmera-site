// palmeraexp.com/pay/<bill>: pay a business's bill with no app and no
// account (Jordan, Dec 23 #87).
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import PayShell, { payLocale } from '@/components/pay/PayShell'
import { BillCheckout } from '@/components/pay/PayUi'
import { fcfa } from '@/components/pay/money'
import { billPage, mobileMoneyLive } from '@/lib/web-pay-server'
import { WebPayError, refundTerms } from '@/lib/web-pay'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Palmera', robots: { index: false, follow: false }, referrer: 'no-referrer' }
const T = { fr: { paid: 'Cette facture est payée.', see: 'Voir le reçu', expired: 'Ce lien a expiré. Demandez-en un nouveau à l’établissement.', cancelled: 'Cette facture a été annulée.', total: 'Total' }, en: { paid: 'This bill is paid.', see: 'See the receipt', expired: 'This link has expired. Ask the business for a new one.', cancelled: 'This bill was cancelled.', total: 'Total' } }

export default async function PayBill({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const [b, locale, mobile] = await Promise.all([billPage(token).catch((e) => { if (e instanceof WebPayError) return null; throw e }), payLocale(), mobileMoneyLive()])
  if (!b) notFound()
  const s = T[locale], day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  return (
    <PayShell>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {b.logo && <img src={b.logo} alt="" width={48} height={48} style={{ borderRadius: '50%', objectFit: 'cover' }} />}<span style={{ fontWeight: 600 }}>{b.business}</span>
      </div>
      <div>
        {b.person && <p style={{ margin: '0 0 0.375rem' }}>{locale === 'fr' ? 'Part de' : 'Share for'} {b.person}</p>}
        <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(1.5rem, 6vw, 2rem)', fontWeight: 500, lineHeight: 1.15, margin: 0, textWrap: 'balance' }}>{b.title}</h1>
        {b.startDate && <p style={{ margin: '0.375rem 0 0' }}>{day(b.startDate)}{b.endDate && b.endDate !== b.startDate ? ` – ${day(b.endDate)}` : ''}</p>}
        {b.note && <p style={{ margin: '0.375rem 0 0' }}>{b.note}</p>}
      </div>
      <div>
        {b.lines.map((l, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.625rem 0', borderTop: '1px solid #DACAB3' }}><span>{l.qty > 1 ? `${l.qty} × ` : ''}{l.description}</span><span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{fcfa(l.amount)}</span></div>)}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '2px solid #14244C', paddingTop: '0.75rem' }}><span>{s.total}</span><strong style={{ fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}>{fcfa(b.total)}</strong></div>
        {b.state === 'waiting' && <p style={{ margin: '0.375rem 0 0', fontSize: '0.875rem' }}>{refundTerms(b.tier, locale === 'fr')}</p>}
      </div>
      {b.state === 'waiting' ? <BillCheckout mobile={mobile} token={token} total={b.total} business={b.business} locale={locale} />
        : <p role="status" style={{ margin: 0, fontWeight: 600 }}>{s[b.state]} {b.state === 'paid' && b.paymentId ? <Link href={`/pay/done/${b.paymentId}`} style={{ color: '#14244C' }}>{s.see}</Link> : null}</p>}
    </PayShell>
  )
}
