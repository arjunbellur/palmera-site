// The receipt, and the ticket for an event. Its address is the secret.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import PayShell, { payLocale } from '@/components/pay/PayShell'
import { WaitForPayment } from '@/components/pay/PayUi'
import { fcfa } from '@/components/pay/money'
import { adminDb } from '@/lib/firebase-admin'
import { mobileMsLeft, refreshPayment } from '@/lib/web-pay-server'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Palmera', robots: { index: false, follow: false }, referrer: 'no-referrer' }
const T = {
  fr: { ok: 'C’est payé. Merci !', wait: 'Nous attendons la confirmation du paiement…', again: 'Réessayer', review: 'Votre paiement est arrivé, mais nous devons vérifier la réservation. Palmera vous contacte très vite.', off: 'Ce paiement n’a pas abouti. Rien n’a été débité.', unsure: 'Ce paiement n’est pas confirmé. Si votre compte a été débité, ne payez pas une deuxième fois : le reçu arrivera par e-mail.', close: 'Le reçu arrive aussi par e-mail : vous pouvez fermer cette page.', reopen: 'Rouvrir la page de paiement', show: 'Montrez ce code à l’entrée.', ref: 'Référence', mail: 'Le reçu part aussi par e-mail.', why: 'Avec l’app Palmera', p: ['Retrouvez vos réservations et vos billets au même endroit.', 'Partagez l’addition avec vos amis.', 'Gagnez des points à chaque sortie.'] },
  en: { ok: 'Paid. Thank you!', wait: 'Waiting for the payment to be confirmed…', again: 'Try again', review: 'Your payment arrived, but we need to check the booking. Palmera will contact you shortly.', off: 'This payment did not go through. Nothing was charged.', unsure: 'This payment is not confirmed. If money left your account, do not pay again: the receipt will come by email.', close: 'The receipt also comes by email, so you can close this page.', reopen: 'Open the payment page again', show: 'Show this code at the door.', ref: 'Reference', mail: 'The receipt is on its way by email too.', why: 'With the Palmera app', p: ['Your bookings and tickets in one place.', 'Split the bill with friends.', 'Earn points every time you go out.'] },
}
export default async function PayDone({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [p, locale] = await Promise.all([refreshPayment(id), payLocale()])
  if (!p) notFound()
  const s = T[locale]
  const b = p.status === 'paid' ? (await adminDb().collection('bookings').doc(p.bookingId).get()).data() : null
  const cancelled = b && ['cancelled', 'declined'].includes(b.status)
  const qr = b && p.kind === 'event' && !cancelled ? await (await import('qrcode')).default.toDataURL(`palmera://checkin?booking=${p.bookingId}&exp=${p.experienceId}`, { width: 640, margin: 2 }) : null
  const when = b?.scheduledFor?.toDate?.() as Date | undefined
  return (
    <PayShell>
      <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(1.5rem, 6vw, 2rem)', fontWeight: 500, lineHeight: 1.15, margin: 0 }}>{p.status === 'paid' ? (cancelled ? (locale === 'fr' ? 'Réservation annulée' : 'Booking cancelled') : s.ok) : p.title}</h1>
      {p.status === 'open' && <WaitForPayment id={id} label={s.wait} />}
      {p.status === 'open' && p.method !== 'card' && p.method && <p style={{ margin: 0 }}>{s.close}{p.payUrl && mobileMsLeft(p) > 60_000 ? <> <a href={p.payUrl} style={{ color: '#14244C' }}>{s.reopen}</a></> : null}</p>}
      {p.status === 'review' && <p style={{ margin: 0 }}>{s.review}</p>}
      {(p.status === 'expired' || p.status === 'failed') && <p style={{ margin: 0 }}>{p.status === 'expired' && p.method && p.method !== 'card' ? s.unsure : s.off}{p.back ? <> <a href={p.back} style={{ color: '#14244C' }}>{s.again}</a></> : null}</p>}
      {b && (<>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {qr && <div style={{ textAlign: 'center' }}><img src={qr} alt={p.bookingId} style={{ width: 'min(100%, 16rem)', borderRadius: '0.75rem' }} /><p style={{ margin: '0.5rem 0 0' }}>{s.show}</p></div>}
        <div>
          <strong>{p.title}</strong><br />{p.business}{when ? <><br />{when.toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(p.kind === 'event' ? { hour: '2-digit', minute: '2-digit' } : {}), timeZone: 'Africa/Dakar' })}</> : null}
          <div style={{ marginTop: '0.75rem' }}>{(p.lines as { name: string; quantity: number }[]).map((l, i) => <div key={i}>{l.quantity > 1 ? `${l.quantity} × ` : ''}{l.name}</div>)}</div>
        </div>
        <div style={{ borderTop: '1px solid #DACAB3', paddingTop: '0.75rem' }}><strong style={{ fontVariantNumeric: 'tabular-nums' }}>{fcfa(p.totalXof)}</strong><br />{s.ref} {p.bookingId}<br /><span style={{ fontSize: '0.875rem' }}>{s.mail}</span></div>
        <div style={{ borderTop: '1px solid #DACAB3', paddingTop: '1rem' }}>
          <strong>{s.why}</strong><ul style={{ margin: '0.5rem 0 1rem', paddingLeft: '1.125rem' }}>{s.p.map((x) => <li key={x}>{x}</li>)}</ul>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.625rem' }}>{[['App Store', 'https://apps.apple.com/app/palmera/id6784757513'], ['Google Play', 'https://play.google.com/store/apps/details?id=com.palmeraexp.app']].map(([n, u]) => <a key={n} href={u} style={{ border: '1px solid #14244C', color: '#14244C', borderRadius: '0.625rem', padding: '0.75rem 1rem', textDecoration: 'none', fontWeight: 600 }}>{n}</a>)}</div>
        </div>
      </>)}
    </PayShell>
  )
}
