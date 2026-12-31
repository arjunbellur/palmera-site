'use client'
// Money that belongs to the businesses, and the accountant's monthly file
// (Jordan, Dec 29: 110). Numbers: src/lib/partner-money.ts.
import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Chip, GhostButton, eyebrow, type Tone } from '@/components/partner/ui'
import { glass, inputStyle } from '@/app/admin/ui'
import { formatAmount as fmt } from '@/lib/money'
import { monthOf, movements, movementsCsv, owedToPartners, sumMovements, type OwedBooking, type Stage } from '@/lib/partner-money'
import type { Booking, LedgerEntry, Payout } from '@/lib/schema'

const sans: React.CSSProperties = { fontFamily: 'var(--font-sans)' }
const small: React.CSSProperties = { ...sans, fontSize: '12px', color: 'var(--pf-muted)' }
const num: React.CSSProperties = { ...sans, color: 'var(--pf-text)', fontVariantNumeric: 'tabular-nums' }
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(8.5rem, 1fr))', gap: '14px' }
const TONE: Record<Stage, Tone> = { held: 'neutral', due: 'gold', sending: 'gold', paid: 'green' }
const day = (d: Date | null) => (d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')
const stageText = (x: OwedBooking) => x.stage === 'held' ? (x.when ? `Held until ${day(x.when)}` : 'Not confirmed yet') : x.stage === 'due' ? (x.when ? `Due by ${day(x.when)}` : 'Due') : x.stage === 'sending' ? 'Payout on its way' : 'Paid out'
const figure = (label: string, value: number) => (
  <div key={label}><div style={small}>{label}</div><div style={{ ...num, fontSize: '16px', fontWeight: 600, marginTop: '2px' }}>{fmt(value)}</div></div>
)

export default function OwedToPartners({ bookings, records, names }: { bookings: Booking[]; records: { ledger: LedgerEntry[]; payouts: Payout[] } | null; names: ReadonlyMap<string | undefined, string> }) {
  const [open, setOpen] = useState(''), [picked, setPicked] = useState('')
  const o = useMemo(() => owedToPartners(bookings, records?.ledger, records?.payouts), [bookings, records])
  const all = useMemo(() => movements(bookings, records?.ledger, records?.payouts), [bookings, records])
  const months = useMemo(() => [...new Set(all.map((m) => monthOf(m.at)))].sort().reverse(), [all])
  if (!records) return <p role="alert" style={{ ...small, color: 'var(--pf-alert)', margin: 0 }}>The payouts could not be loaded. Refresh the page.</p>
  const month = months.includes(picked) ? picked : months[0] ?? '', rows = all.filter((m) => monthOf(m.at) === month), s = sumMovements(rows)
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([movementsCsv(rows, names)], { type: 'text/csv;charset=utf-8' }))
    a.download = `palmera-accounts-${month}.csv`; a.click(); URL.revokeObjectURL(a.href)
  }
  if (!all.length) return <p style={{ ...small, margin: 0 }}>No money collected yet.</p>
  const t = o.total
  const list = o.rows.filter((r) => r.paid > 0 || r.owed !== 0)
  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <div className="pf-glass" style={glass}>
        <div style={small}>Owed to partners</div>
        <div style={{ ...num, fontSize: '26px', fontWeight: 600, margin: '2px 0 14px' }}>{fmt(t.owed)} <span style={{ fontSize: '12px', fontWeight: 400, color: 'var(--pf-muted)' }}>XOF</span></div>
        <div style={grid}>
          {figure('To pay out', t.due)}{figure('Held', t.held)}
          {t.sending > 0 && figure('Payout on its way', t.sending)}{t.corrections !== 0 && figure('Corrections', t.corrections)}{figure('Paid out', t.paidOut)}
        </div>
        <p style={{ ...small, margin: '14px 0 0' }}>{([['Card', t.rails.card], ['Mobile money', t.rails.mobile], ['Other', t.rails.other]] as const).filter(([, v]) => v > 0).map(([l, v]) => `${l} ${fmt(v)}`).join(' · ')}</p>
      </div>

      <div className="pf-glass" style={{ borderRadius: '16px', overflow: 'hidden' }}>
        {list.map((r, i) => (
          <div key={r.id} style={{ borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
            <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? '' : r.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 18px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', color: 'inherit' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ ...sans, display: 'block', fontSize: '14px', fontWeight: 600, color: 'var(--pf-text)' }}>{names.get(r.id) || 'Untitled'}</span>
                <span style={{ ...small, display: 'block', marginTop: '2px' }}>Guests paid {fmt(r.paid)} · Commission {fmt(r.commission)}{r.paidOut > 0 ? ` · Paid out ${fmt(r.paidOut)}` : ''}</span>
              </span>
              <span style={{ ...num, fontSize: '14px', fontWeight: 600, whiteSpace: 'nowrap' }}>{fmt(r.owed)}</span>
              <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ color: 'var(--pf-faint)', transform: open === r.id ? 'rotate(180deg)' : 'none', flexShrink: 0 }} />
            </button>
            {open === r.id && (
              <div style={{ padding: '0 18px 12px' }}>
                {r.corrections !== 0 && <div style={{ ...small, padding: '8px 0' }}>Corrections {fmt(r.corrections)}</div>}
                {r.bookings.map((x) => (
                  <div key={x.b.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 12px', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--pf-border)' }}>
                    <span style={{ flex: '1 1 12rem', minWidth: 0 }}>
                      <span style={{ ...sans, display: 'block', fontSize: '13px', color: 'var(--pf-text)' }}>{x.b.title}</span>
                      <span style={{ ...small, fontSize: '11.5px' }}>{x.b.id} · Paid {fmt(x.paid)} · Commission {fmt(x.commission)}</span>
                    </span>
                    {x.stage !== 'paid' && x.cardAt && <Chip tone="neutral">{x.cardAt === 'bank' ? 'In Palmera’s bank' : 'In the pawaPay wallet'}</Chip>}
                    <Chip tone={TONE[x.stage]}>{stageText(x)}</Chip>
                    <span style={{ ...num, fontSize: '13px', minWidth: '5rem', textAlign: 'right' }}>{fmt(x.business)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', margin: '6px 0 10px' }}>
          <span style={eyebrow}>For the accountant</span>
          <select aria-label="Month" value={month} onChange={(e) => setPicked(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
            {months.map((m) => <option key={m} value={m}>{new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</option>)}
          </select>
          <span style={{ marginLeft: 'auto' }}><GhostButton tone="gold" onClick={download}>Download</GhostButton></span>
        </div>
        <div className="pf-glass" style={{ ...glass, ...grid }}>
          {figure('Guests paid', s.guestPaid)}{figure('Commission (revenue)', s.commission)}{figure('Owed to partners, change', s.owed)}{figure('Paid to partners', s.paidOut)}{figure('Refunded', s.refunded)}
          {s.refundToSend > 0 && figure('Refunds still to send', s.refundToSend)}
        </div>
      </div>
    </div>
  )
}
