'use client'
// Every business's money for one period, all payment methods together.
import Link from 'next/link'
import { useMemo } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Money, card, eyebrow } from '@/components/partner/ui'
import { BarChart } from '@/components/charts'
import { FilterChip, inputStyle, glass } from '@/app/admin/ui'
import { formatAmount as fmt, toDate } from '@/lib/money'
import { PERIODS, isoDay, moneyOverview, periodRange } from '@/lib/money-overview'
import type { Booking } from '@/lib/schema'

const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)' }
const short = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
const date = (t: number, year = false) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC', ...(year ? { year: 'numeric' } : {}) })

export default function MoneyOverview({ bookings, names }: { bookings: Booking[]; names: Map<string | undefined, string> }) {
  const router = useRouter(), pathname = usePathname(), sp = useSearchParams()
  const p = sp.get('p') || '30', from = sp.get('pf') || '', to = sp.get('pt') || ''
  const set = (next: Record<string, string>) => {
    const q = new URLSearchParams(sp.toString())
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v); else q.delete(k)
    router.replace(`${pathname}?${q}`, { scroll: false })
  }
  const first = useMemo(() => bookings.reduce((m, b) => Math.min(m, toDate(b.createdAt)?.getTime() ?? m), Date.now()), [bookings])
  const range = periodRange(p, from, to, first)
  const o = useMemo(() => moneyOverview(bookings, { start: range.start, end: range.end }), [bookings, range.start, range.end])
  const months = useMemo(() => {
    const out: string[] = [], now = new Date(), d = new Date(first)
    for (let t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)); t >= new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); t.setUTCMonth(t.getUTCMonth() - 1)) out.push(isoDay(t.getTime()).slice(0, 7))
    return out
  }, [first])
  const last = range.end - 1
  const tiles: [string, number, string][] = [
    ['Paid by guests', o.total.paid, `${o.total.n} booking${o.total.n === 1 ? '' : 's'}${p === 'all' ? '' : ` · ${fmt(o.before)} the ${o.days === 1 ? 'day' : `${o.days} days`} before`}`],
    ['Palmera keeps', o.total.palmera, ''], ['Businesses’ share', o.total.business, ''],
    ...(o.total.refunded > 0 ? [['Refunds', o.total.refunded, 'not in the totals'] as [string, number, string]] : []),
  ]
  return (
    <section aria-label="Money across all businesses" style={{ marginBottom: '26px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '14px' }}>
        {PERIODS.map(([k, label]) => <FilterChip key={k} active={p === k} onClick={() => set({ p: k, pf: '', pt: '' })}>{label}</FilterChip>)}
        <select aria-label="Month" value={/^\d{4}-/.test(p) ? p : ''} onChange={(e) => set({ p: e.target.value, pf: '', pt: '' })} style={{ ...inputStyle, width: 'auto' }}>
          <option value="">Month</option>
          {months.map((m) => <option key={m} value={m}>{new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</option>)}
        </select>
        <FilterChip active={p === 'custom'} onClick={() => set({ p: 'custom', pf: isoDay(range.start), pt: isoDay(last) })}>Custom</FilterChip>
        {p === 'custom' && <>
          <input aria-label="From" type="date" value={from} onChange={(e) => set({ pf: e.target.value })} style={{ ...inputStyle, width: 'auto' }} />
          <input aria-label="To" type="date" value={to} onChange={(e) => set({ pt: e.target.value })} style={{ ...inputStyle, width: 'auto' }} />
        </>}
        <span style={{ ...small, marginLeft: 'auto' }}>{date(range.start, true)} to {date(last, true)}</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '12px', marginBottom: '12px' }}>
        {tiles.map(([label, amount, sub]) => (
          <div key={label} className="pf-glass" style={glass}>
            <div style={eyebrow}>{label}</div>
            <div style={{ marginTop: '8px' }}><Money amount={fmt(amount)} size={label === 'Paid by guests' ? 34 : 24} /></div>
            {sub && <div style={{ ...small, marginTop: '8px' }}>{sub}</div>}
          </div>
        ))}
      </div>

      {o.total.paid > 0 && <BarChart data={o.bars.map((b) => ({ label: date(b.start), value: b.paid, display: short(b.paid) }))} />}

      {o.clients.length === 0 ? <p style={{ ...small, margin: '4px 0 0' }}>No money in this period.</p> : (
        <div style={{ ...card, padding: '4px 18px', marginTop: '12px' }}>
          {o.clients.map((c, i) => (
            <Link key={c.id} href={`/admin/companies/${c.id}?tab=reservations`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', padding: '13px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', textDecoration: 'none' }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontFamily: 'var(--font-sans)', fontSize: '14px', color: 'var(--pf-text)' }}>{names.get(c.id) || 'Untitled'}</span>
                <span style={small}>{c.n} booking{c.n === 1 ? '' : 's'} · Palmera {fmt(c.palmera)} · Business {fmt(c.business)}{c.refunded > 0 ? ` · Refunds ${fmt(c.refunded)}` : ''}</span>
              </span>
              <Money amount={fmt(c.paid)} size={18} />
            </Link>
          ))}
        </div>
      )}
      {o.methods.length > 0 && <p style={{ ...small, margin: '12px 0 0' }}>{o.methods.map(([m, v]) => `${m} ${fmt(v)}`).join(' · ')}</p>}
    </section>
  )
}
