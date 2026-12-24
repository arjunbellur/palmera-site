'use client'
// A bill's pay link: QR code for the desk, WhatsApp, copy (Dec 23 #87).
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import type { BillView } from '@/lib/bills'
import { PrimaryButton, GhostButton, Chip } from '@/components/partner/ui'

const T = {
  fr: { make: 'Lien de paiement', renew: 'Nouveau lien', qr: 'QR code', wa: 'WhatsApp', copy: 'Copier le lien', copied: 'Copié', state: { waiting: 'En attente', paid: 'Payé', expired: 'Expiré', cancelled: 'Annulé' }, until: 'Valable jusqu’au', h: { 24: '24 h', 48: '48 h', 168: '7 jours' } as Record<number, string>, msg: (b: BillView, u: string) => `${b.companyName} : ${b.title}. Payez ici, sans compte : ${u}` },
  en: { make: 'Payment link', renew: 'New link', qr: 'QR code', wa: 'WhatsApp', copy: 'Copy link', copied: 'Copied', state: { waiting: 'Waiting', paid: 'Paid', expired: 'Expired', cancelled: 'Cancelled' }, until: 'Valid until', h: { 24: '24 h', 48: '48 h', 168: '7 days' } as Record<number, string>, msg: (b: BillView, u: string) => `${b.companyName}: ${b.title}. Pay here, no account needed: ${u}` },
}
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }

export default function BillLink({ bill, api, locale, on, onBill, onError }: { bill: BillView; api: string; locale: 'fr' | 'en'; on: boolean; onBill: (b: BillView) => void; onError: (m: string) => void }) {
  const s = T[locale], w = bill.web
  const [hours, setHours] = useState(48)
  const [busy, setBusy] = useState(false)
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => { setQr('') }, [w?.url])
  const make = async () => { setBusy(true); try { onBill((await adminApi<{ bill: BillView }>('POST', api, { action: 'web_link', billId: bill.id, hours })).bill) } catch (e) { onError((e as Error).message) } setBusy(false) }
  if (!w && (!on || bill.status !== 'draft')) return null
  const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: '8px 12px', alignItems: 'center', padding: '12px 0', borderTop: '1px solid var(--pf-border)' }
  return (
    <div style={row}>
      {w && <Chip tone={w.state === 'paid' ? 'green' : w.state === 'waiting' ? 'gold' : 'neutral'}>{s.state[w.state]}</Chip>}
      {w?.state === 'paid' && w.guest && <span style={{ ...faint, color: 'var(--pf-text)', fontSize: '13px' }}>{w.guest.name} · {w.guest.phone}</span>}
      {w?.state === 'waiting' && (<>
        <PrimaryButton onClick={async () => setQr(qr ? '' : await (await import('qrcode')).default.toDataURL(w.url, { width: 720, margin: 2 }))}>{s.qr}</PrimaryButton>
        <a href={`https://wa.me/${bill.payers.find((p) => p.phone)?.phone.replace(/\D/g, '') || ''}?text=${encodeURIComponent(s.msg(bill, w.url))}`} target="_blank" rel="noopener noreferrer" style={{ ...faint, fontSize: '13px', color: 'var(--pf-text)', border: '1px solid var(--pf-border-strong)', borderRadius: '999px', padding: '9px 16px', textDecoration: 'none' }}>{s.wa}</a>
        <GhostButton onClick={() => { void navigator.clipboard?.writeText(w.url); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? s.copied : s.copy}</GhostButton>
        <span style={faint}>{s.until} {new Date(w.expiresAt).toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
      </>)}
      {on && bill.status === 'draft' && w?.state !== 'waiting' && (<>
        <PrimaryButton disabled={busy} onClick={make}>{busy ? '…' : w ? s.renew : s.make}</PrimaryButton>
        <select aria-label={s.until} value={hours} onChange={(e) => setHours(Number(e.target.value))} style={{ ...faint, background: 'transparent', color: 'var(--pf-text)', border: '1px solid var(--pf-border)', borderRadius: '10px', padding: '8px 10px' }}>{[24, 48, 168].map((h) => <option key={h} value={h}>{s.h[h]}</option>)}</select>
      </>)}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {qr && <img src={qr} alt={s.qr} style={{ flexBasis: '100%', maxWidth: '18rem', borderRadius: '12px' }} />}
    </div>
  )
}
