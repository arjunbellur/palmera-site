'use client'
// Money by payment method and by event (Jordan, Dec 24 to 28 list: 100, 104).
// One component for the business's Earnings and Palmera's Money page.
import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Booking, OptionGroup } from '@/lib/schema'
import { METHOD_LABEL, between, byEvent, byMethod, counts, csvCell, paidParts, type EventMoney as Ev } from '@/lib/event-money'
import { formatAmount, toDate } from '@/lib/money'
import { cardShape, eyebrow, fieldStyle } from './ui'

const T = {
  en: { all: 'All dates', from: 'From', to: 'To', every: 'All events', total: 'Paid by clients', commission: 'Commission', out: 'Paid out', due: 'To be paid out', events: 'By event', pay1: 'payment', pay: 'payments', tickets: 'tickets', tables: 'tables', bookings: 'bookings', none: 'No payments for these dates.', csv: 'Download', guest: 'Guest', method: 'Payment', business: 'All businesses', clear: 'Clear', cashout: 'taken once, at cash-out' },
  fr: { all: 'Toutes les dates', from: 'Du', to: 'Au', every: 'Tous les événements', total: 'Payé par les clients', commission: 'Commission', out: 'Versé', due: 'À verser', events: 'Par événement', pay1: 'paiement', pay: 'paiements', tickets: 'billets', tables: 'tables', bookings: 'réservations', none: 'Aucun paiement à ces dates.', csv: 'Télécharger', guest: 'Client', method: 'Paiement', business: 'Tous les établissements', clear: 'Effacer', cashout: 'prélevée une fois, au retrait' },
} as const

export default function EventMoney({ bookings, groups, paidIds, locale, atCashout, businesses, fileName }: {
  bookings: Booking[]; groups?: ReadonlyMap<string, OptionGroup[]>; paidIds?: ReadonlySet<string>
  locale: 'en' | 'fr'; atCashout?: boolean; /** Palmera's page: pick a business. */ businesses?: ReadonlyMap<string | undefined, string>; fileName: string
}) {
  const s = T[locale]
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [event, setEvent] = useState(''), [biz, setBiz] = useState(''), [open, setOpen] = useState('')
  const base = useMemo(() => bookings.filter((b) => counts(b) && (!biz || b.companyId === biz)), [bookings, biz])
  const allEvents = useMemo(() => byEvent(base, groups), [base, groups])
  const chosen = useMemo(() => between(base, from, to).filter((b) => !event || (b.experienceId || b.title) === event), [base, from, to, event])
  const events = useMemo(() => byEvent(chosen, groups, paidIds), [chosen, groups, paidIds])
  const methods = useMemo(() => byMethod(chosen), [chosen])
  const sum = (k: 'gross' | 'commission' | 'paidOut' | 'pending') => events.reduce((t, e) => t + e[k], 0)
  const day = (d: Date | null) => (d ? d.toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
  const how = (b: Booking) => paidParts(b).map((p) => METHOD_LABEL[p.method][locale]).filter((x, i, a) => a.indexOf(x) === i).join(' + ')
  const many = (n: number, w: string) => `${n} ${n === 1 ? w.replace(/s$/, '') : w}`
  const sold = (e: Ev) => [[e.tickets, s.tickets], [e.tables, s.tables]].filter(([n]) => n).map(([n, w]) => many(n as number, w as string)).join(' · ') || many(e.bookings.length, s.bookings)

  const download = () => {
    const head = ['date', 'event', ...(businesses ? ['business'] : []), 'guest', 'payment_method', 'paid_by_client', 'commission', 'net', 'paid_out', 'booking_id']
    const rows = events.flatMap((e) => e.bookings.flatMap((b) => {
      // One line per payment. The commission and net sit on the first line of a booking, so columns add up.
      return paidParts(b).map((p, i) => [toDate(b.scheduledFor)?.toISOString().slice(0, 10) ?? '', b.title, ...(businesses ? [businesses.get(b.companyId) ?? ''] : []), b.customerName || '', METHOD_LABEL[p.method][locale],
        p.amount, i ? 0 : b.commissionAmount || 0, i ? 0 : b.payoutAmount || 0, i ? 0 : b.id && paidIds?.has(b.id) ? b.payoutAmount || 0 : 0, b.id || ''])
    }))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\ufeff' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }))
    a.download = `${fileName.replace(/\W+/g, '-').toLowerCase()}.csv`
    a.click(); URL.revokeObjectURL(a.href)
  }

  const sans: React.CSSProperties = { fontFamily: 'var(--font-sans)' }
  const field: React.CSSProperties = { ...fieldStyle, width: 'auto', padding: '7px 10px', fontSize: '12.5px' }
  const figure = (label: string, value: number, note?: string) => (
    <div key={label}>
      <div style={{ ...sans, fontSize: '11.5px', color: 'var(--pf-muted)' }}>{label}</div>
      <div style={{ ...sans, fontSize: '16px', fontWeight: 600, color: 'var(--pf-text)', fontVariantNumeric: 'tabular-nums', marginTop: '2px' }}>{formatAmount(value)}</div>
      {note && <div style={{ ...sans, fontSize: '10.5px', color: 'var(--pf-faint)' }}>{note}</div>}
    </div>
  )
  const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(8.5rem, 1fr))', gap: '14px' }

  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 12px', alignItems: 'center' }}>
        {businesses && (
          <select aria-label={s.business} value={biz} onChange={(e) => { setBiz(e.target.value); setEvent('') }} style={field}>
            <option value="">{s.business}</option>
            {[...new Set(bookings.filter(counts).map((b) => b.companyId))].map((id) => [id, businesses.get(id) ?? '—'] as const).sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        <select aria-label={s.every} value={event} onChange={(e) => setEvent(e.target.value)} style={{ ...field, maxWidth: '16rem' }}>
          <option value="">{s.every}</option>
          {allEvents.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
        </select>
        {([[s.from, from, setFrom], [s.to, to, setTo]] as const).map(([label, value, set]) => (
          <label key={label} style={{ ...sans, fontSize: '12px', color: 'var(--pf-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>{label}
            <input type="date" value={value} onChange={(e) => set(e.target.value)} style={field} />
          </label>
        ))}
        {(from || to || event || biz) && <button type="button" onClick={() => { setFrom(''); setTo(''); setEvent(''); setBiz('') }} style={{ ...sans, background: 'none', border: 'none', color: 'var(--pf-gold)', fontSize: '12px', cursor: 'pointer', padding: '8px 4px' }}>{s.clear}</button>}
        {events.length > 0 && <button type="button" onClick={download} style={{ ...sans, marginLeft: 'auto', background: 'transparent', border: '1px solid var(--pf-border-strong)', borderRadius: '999px', padding: '8px 14px', color: 'var(--pf-gold)', fontSize: '12px', cursor: 'pointer' }}>{s.csv}</button>}
      </div>

      {events.length === 0 ? <p style={{ ...sans, fontSize: '13px', color: 'var(--pf-muted)', margin: 0 }}>{s.none}</p> : <>
        <div className="pf-glass" style={cardShape}>
          <div style={{ ...sans, fontSize: '12px', color: 'var(--pf-muted)' }}>{s.total}</div>
          <div style={{ ...sans, fontSize: '26px', fontWeight: 600, color: 'var(--pf-text)', fontVariantNumeric: 'tabular-nums', margin: '2px 0 14px' }}>{formatAmount(sum('gross'))} <span style={{ fontSize: '12px', fontWeight: 400, color: 'var(--pf-muted)' }}>XOF</span></div>
          <div data-methods style={grid}>{methods.map((m) => figure(METHOD_LABEL[m.method][locale], m.amount, `${m.count} ${m.count === 1 ? s.pay1 : s.pay}`))}</div>
        </div>

        <div>
          <div style={{ ...eyebrow, margin: '4px 0 8px' }}>{s.events}</div>
          <div className="pf-glass" style={{ borderRadius: '16px', overflow: 'hidden' }}>
            {events.map((e, i) => {
              const on = open === e.id
              return (
                <div key={e.id} style={{ borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
                  <button type="button" aria-expanded={on} onClick={() => setOpen(on ? '' : e.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 18px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', color: 'inherit' }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ ...sans, display: 'block', fontSize: '14px', fontWeight: 600, color: 'var(--pf-text)' }}>{e.title}</span>
                      <span style={{ ...sans, display: 'block', fontSize: '11.5px', color: 'var(--pf-muted)', marginTop: '2px' }}>{[businesses && !biz ? businesses.get(e.bookings[0]?.companyId) : '', day(e.when), sold(e)].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span style={{ ...sans, fontSize: '14px', fontWeight: 600, color: 'var(--pf-text)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{formatAmount(e.gross)}</span>
                    <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ color: 'var(--pf-faint)', transform: on ? 'rotate(180deg)' : 'none', flexShrink: 0 }} />
                  </button>
                  {on && (
                    <div style={{ padding: '2px 18px 16px', display: 'grid', gap: '16px' }}>
                      <div style={grid}>
                        {figure(s.total, e.gross)}{figure(s.commission, e.commission, atCashout ? s.cashout : undefined)}{figure(s.out, e.paidOut)}{figure(s.due, e.pending)}
                      </div>
                      <div style={grid}>{e.methods.map((m) => figure(METHOD_LABEL[m.method][locale], m.amount, `${m.count} ${m.count === 1 ? s.pay1 : s.pay}`))}</div>
                      <div>
                        {e.bookings.map((b) => (
                          <div key={b.id} style={{ ...sans, display: 'flex', gap: '12px', alignItems: 'baseline', padding: '9px 0', borderTop: '1px solid var(--pf-border)', fontSize: '12.5px' }}>
                            <span style={{ flex: 1, minWidth: 0, color: 'var(--pf-text)' }}>{b.customerName || '—'}<span style={{ display: 'block', fontSize: '11px', color: 'var(--pf-faint)' }}>{day(toDate(b.scheduledFor))}</span></span>
                            <span style={{ color: 'var(--pf-muted)', textAlign: 'right' }}>{how(b)}</span>
                            <span style={{ color: 'var(--pf-text)', fontVariantNumeric: 'tabular-nums', minWidth: '5rem', textAlign: 'right' }}>{formatAmount(b.bookingTotal)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </>}
    </div>
  )
}
