'use client'
// Stripe or pawaPay reference of a booking's payments: copy it, or open it.
import { useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { paymentRefs } from '@/lib/payment-ref'
import type { Booking } from '@/lib/schema'

const icon: React.CSSProperties = { width: '28px', height: '28px', display: 'inline-grid', placeItems: 'center', background: 'none', border: 'none', padding: 0, color: 'var(--pf-gold)', cursor: 'pointer' }
export default function PaymentRefs({ booking }: { booking: Pick<Booking, 'payment' | 'copayPayments'> }) {
  const [copied, setCopied] = useState('')
  const refs = paymentRefs(booking)
  if (!refs.length) return null
  const copy = async (id: string) => { try { await navigator.clipboard.writeText(id); setCopied(id); setTimeout(() => setCopied(''), 1500) } catch { /* the id is on screen, to select by hand */ } }
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '0 12px', fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)' }}>
      {refs.map((r) => (
        <span key={r.id} style={{ display: 'inline-flex', alignItems: 'center', minWidth: 0, maxWidth: '100%' }}>
          <span title={r.id} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '19rem', userSelect: 'all' }}>{r.label} {r.id}</span>
          <button type="button" aria-label={copied === r.id ? 'Copied' : `Copy the ${r.label} reference`} onClick={() => copy(r.id)} style={icon}>{copied === r.id ? <Check size={13} strokeWidth={2} /> : <Copy size={13} strokeWidth={1.75} />}</button>
          {r.href && <a href={r.href} target="_blank" rel="noreferrer" aria-label={`Open in ${r.label}`} style={icon}><ExternalLink size={13} strokeWidth={1.75} /></a>}
        </span>
      ))}
    </span>
  )
}
