// "Unsubscribe" in the app emails.
import type { Metadata } from 'next'
import PayShell, { payLocale } from '@/components/pay/PayShell'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Palmera', robots: { index: false, follow: false }, referrer: 'no-referrer' }
const T = {
  fr: { ask: 'Ne plus recevoir ces e-mails ?', yes: 'Se désabonner', done: 'C’est fait.', body: 'Tes tickets et reçus arrivent toujours par e-mail.', bad: 'Ce lien ne fonctionne pas.' },
  en: { ask: 'Stop these emails?', yes: 'Unsubscribe', done: 'Done.', body: 'Your tickets and receipts still come by email.', bad: 'This link does not work.' },
}
export default async function StopEmails({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string }> }) {
  const [{ token }, { done }, locale] = await Promise.all([params, searchParams, payLocale()])
  const s = T[locale]
  return (
    <PayShell>
      <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(1.5rem, 6vw, 2rem)', fontWeight: 500, lineHeight: 1.15, margin: 0 }}>{done === '1' ? s.done : done ? s.bad : s.ask}</h1>
      {done !== '0' && <p style={{ margin: 0 }}>{s.body}</p>}
      {!done && (
        <form method="post" action={`/api/email/stop?page=1&t=${encodeURIComponent(token)}`}>
          <button type="submit" style={{ width: '100%', minHeight: '3rem', border: 0, borderRadius: '0.625rem', background: '#14244C', color: '#F5E8D2', font: 'inherit', fontWeight: 600, cursor: 'pointer' }}>{s.yes}</button>
        </form>
      )}
    </PayShell>
  )
}
