'use client'
// A bill's pay links: one for the whole bill, or one per person when several
// pay (Jordan, Dec 23 #87 and Dec 25). QR code for the desk, WhatsApp, copy.
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import type { BillView, BillWebLink } from '@/lib/bills'
import { PrimaryButton, GhostButton, Chip } from '@/components/partner/ui'

const T = {
  fr: { make: 'Lien de paiement', makeMany: 'Liens de paiement', qr: 'QR code', wa: 'WhatsApp', copy: 'Copier le lien', copied: 'Copié', state: { waiting: 'En attente', paid: 'Payé', expired: 'Expiré', cancelled: 'Annulé' }, msg: (b: BillView, u: string) => `${b.companyName} : ${b.title}. Payez ici, sans compte : ${u}` },
  en: { make: 'Payment link', makeMany: 'Payment links', qr: 'QR code', wa: 'WhatsApp', copy: 'Copy link', copied: 'Copied', state: { waiting: 'Waiting', paid: 'Paid', expired: 'Expired', cancelled: 'Cancelled' }, msg: (b: BillView, u: string) => `${b.companyName}: ${b.title}. Pay here, no account needed: ${u}` },
}
const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: '8px 12px', alignItems: 'center', padding: '12px 0', borderTop: '1px solid var(--pf-border)' }

function One({ bill, link, locale }: { bill: BillView; link: BillWebLink; locale: 'fr' | 'en' }) {
  const s = T[locale]
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => { setQr('') }, [link.url])
  return (
    <div style={row}>
      {link.payerId && <span style={{ ...small, flex: '1 1 140px' }}>{link.name} · {link.amount.toLocaleString('fr-FR')} XOF</span>}
      <Chip tone={link.state === 'paid' ? 'green' : link.state === 'waiting' ? 'gold' : 'neutral'}>{s.state[link.state]}</Chip>
      {link.state === 'paid' && link.guest && <span style={small}>{link.guest.name} · {link.guest.phone}</span>}
      {link.state === 'waiting' && (<>
        <PrimaryButton onClick={async () => setQr(qr ? '' : await (await import('qrcode')).default.toDataURL(link.url, { width: 720, margin: 2 }))}>{s.qr}</PrimaryButton>
        <a href={`https://wa.me/${link.phone.replace(/\D/g, '')}?text=${encodeURIComponent(s.msg(bill, link.url))}`} target="_blank" rel="noopener noreferrer" style={{ ...small, border: '1px solid var(--pf-border-strong)', borderRadius: '999px', padding: '9px 16px', textDecoration: 'none' }}>{s.wa}</a>
        <GhostButton onClick={() => { void navigator.clipboard?.writeText(link.url); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? s.copied : s.copy}</GhostButton>
      </>)}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr && <img src={qr} alt={s.qr} style={{ flexBasis: '100%', maxWidth: '18rem', borderRadius: '12px' }} />}
    </div>
  )
}

export default function BillLink({ bill, api, locale, on, onBill, onError }: { bill: BillView; api: string; locale: 'fr' | 'en'; on: boolean; onBill: (b: BillView) => void; onError: (m: string) => void }) {
  const s = T[locale], w = bill.web
  const [busy, setBusy] = useState(false)
  const make = async () => { setBusy(true); try { onBill((await adminApi<{ bill: BillView }>('POST', api, { action: 'web_link', billId: bill.id })).bill) } catch (e) { onError((e as Error).message) } setBusy(false) }
  return (<>
    {w?.links.map((l) => <One key={l.payerId || 'all'} bill={bill} link={l} locale={locale} />)}
    {on && bill.status === 'draft' && w?.state !== 'waiting' && <div style={row}><PrimaryButton disabled={busy} onClick={make}>{busy ? '…' : bill.payers.length > 1 ? s.makeMany : s.make}</PrimaryButton></div>}
  </>)
}
