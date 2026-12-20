'use client'
// Orders guests place during the event (listings with "Order at the event"):
// live, the ones to serve first. Staff tap Served, or scan the guest's order
// code in the scanner. Renders nothing until a business has an order.
import { useEffect, useState } from 'react'
import { subscribeEventOrders, serveEventOrder } from '@/lib/firestore'
import { formatXOF } from '@/lib/money'
import type { EventOrder } from '@/lib/schema'
import { Chip, PrimaryButton } from '@/components/partner/ui'

const STR = {
  en: { title: 'Orders', toServe: 'to serve', served: 'Served', serve: 'Mark served', paid: 'Paid', unpaid: 'Not paid', err: 'That did not save. Try again.', showServed: (n: number) => `Served (${n})` },
  fr: { title: 'Commandes', toServe: 'à servir', served: 'Servi', serve: 'Marquer servi', paid: 'Payé', unpaid: 'Non payé', err: 'Enregistrement impossible. Réessayez.', showServed: (n: number) => `Servies (${n})` },
}
export const orderItems = (o: EventOrder) => (o.items || []).map((i) => (i.quantity > 1 ? `${i.name} ×${i.quantity}` : i.name)).join(', ')
/** The short code the guest's order screen shows, to match by eye. */
export const orderCode = (o: EventOrder) => (o.id || '').slice(-4).toUpperCase()

export function useEventOrders(companyId?: string | null) {
  const [orders, setOrders] = useState<EventOrder[]>([])
  useEffect(() => { if (!companyId) { setOrders([]); return } return subscribeEventOrders(companyId, setOrders) }, [companyId])
  return orders
}

export default function EventOrders({ orders, uid, locale, showMoney = true }: { orders: EventOrder[]; uid: string; locale: 'fr' | 'en'; showMoney?: boolean }) {
  const S = STR[locale]
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  if (orders.length === 0) return null
  const waiting = orders.filter((o) => o.status !== 'served').reverse()   // oldest first: first come, first served
  const served = orders.filter((o) => o.status === 'served')
  // Sold vs served, by drink (paid orders only).
  const by = new Map<string, { sold: number; served: number }>()
  for (const o of orders) if (o.paymentStatus === 'paid') for (const i of o.items || []) {
    const t = by.get(i.name) || { sold: 0, served: 0 }; const q = Math.max(1, Number(i.quantity) || 1)
    t.sold += q; if (o.status === 'served') t.served += q; by.set(i.name, t)
  }
  const tally = [...by.entries()].sort((a, b) => b[1].sold - a[1].sold)
  const serve = async (o: EventOrder) => {
    setBusy(o.id!); setError('')
    try { await serveEventOrder(o.id!, uid) } catch { setError(S.err) }
    setBusy('')
  }
  const row = (o: EventOrder, i: number) => (
    <div key={o.id} style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', padding: '12px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', opacity: busy === o.id ? 0.6 : 1 }}>
      <span style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: '12px', color: 'var(--pf-gold)', flex: '0 0 3rem' }}>{orderCode(o)}</span>
      <div style={{ flex: '1 1 12rem', minWidth: 0 }}>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: '14px', color: 'var(--pf-text)' }}>{orderItems(o) || '—'}</div>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }}>{o.customerName || '—'}{showMoney && o.total ? ` · ${formatXOF(o.total, o.currency)}` : ''}</div>
      </div>
      <Chip tone={o.paymentStatus === 'paid' ? 'green' : 'alert'}>{o.paymentStatus === 'paid' ? S.paid : S.unpaid}</Chip>
      {o.status === 'served' ? <Chip tone="neutral">{S.served}</Chip>
        : o.paymentStatus === 'paid' && <PrimaryButton disabled={!!busy} onClick={() => serve(o)}>{S.serve}</PrimaryButton>}
    </div>
  )
  return (
    <section className="pf-glass" style={{ width: '100%', borderRadius: '16px', padding: '14px 18px', marginBottom: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
        <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '16px', fontWeight: 600, color: 'var(--pf-text)', margin: 0 }}>{S.title}</h2>
        <Chip tone={waiting.length ? 'gold' : 'neutral'}>{waiting.length} {S.toServe}</Chip>
        {served.length > 0 && <button type="button" onClick={() => setOpen((v) => !v)} style={{ marginLeft: 'auto', background: 'transparent', border: 'none', color: 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '12px', cursor: 'pointer', minHeight: '32px' }}>{S.showServed(served.length)}</button>}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', margin: '8px 0 2px', fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)' }}>
        {tally.map(([n, t]) => <span key={n}>{n} <strong style={{ color: 'var(--pf-text)', fontWeight: 600 }}>{t.served}/{t.sold}</strong></span>)}
      </div>
      {error && <p role="alert" style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-alert)', margin: '8px 0 0' }}>{error}</p>}
      {waiting.map(row)}
      {open && served.map((o, i) => row(o, i + waiting.length))}
    </section>
  )
}
