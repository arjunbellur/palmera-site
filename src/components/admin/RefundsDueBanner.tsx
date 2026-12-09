'use client'
// Shown at the top of every admin page while a guest's refund has not gone
// back, counting down to the 48 hours we promise guests. Deliberately not
// dismissible: it leaves when the refund is marked as sent on Money, and
// not before.
import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { formatAmount } from '@/lib/money'
import { durationText, refundDeadline, refundFailureText } from '@/lib/refunds'
import type { RefundDueRow } from '@/lib/use-refunds-due'

export function RefundsDueBanner({ rows, total }: { rows: RefundDueRow[]; total: number }) {
  if (rows.length === 0) return null
  const one = rows.length === 1
  const deadlines = rows.map((r) => refundDeadline(r.due))
  const overdue = deadlines.filter((d) => d.overdue).length
  const tightest = deadlines.filter((d) => d.leftMs !== null).sort((a, z) => a.leftMs! - z.leftMs!)[0]
  const headline = overdue > 0
    ? (one ? 'A refund is overdue' : `${overdue} of ${rows.length} refunds are overdue`)
    : one ? 'A refund has not reached the guest' : `${rows.length} refunds have not reached the guests`
  return (
    <div role="alert" style={{ marginBottom: '18px', padding: '14px 16px', borderRadius: '16px', border: '1px solid var(--pf-alert)', background: 'var(--pf-alert-soft)', display: 'flex', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
      <span style={{ color: 'var(--pf-alert)', lineHeight: 0, marginTop: '2px', flexShrink: 0 }}><AlertTriangle size={18} strokeWidth={1.75} /></span>
      <div style={{ flex: '1 1 12rem', minWidth: 0 }}>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: '13.5px', fontWeight: 600, color: 'var(--pf-head)' }}>
          {headline} · {formatAmount(total)} XOF
        </div>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: overdue > 0 ? 'var(--pf-alert)' : 'var(--pf-muted)', marginTop: '3px' }}>
          We promise guests their refund within 48 hours.{overdue === 0 && tightest ? ` ${durationText(tightest.leftMs!)} left.` : ''}
        </div>
        {rows.slice(0, 3).map(({ b, due }) => { const d = refundDeadline(due); return (
          <div key={b.id} style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-text)', marginTop: '7px', lineHeight: 1.45 }}>
            <strong style={{ fontWeight: 600 }}>{b.title || 'Booking'}</strong> · {b.customerName || 'guest'} · {formatAmount(due.total)} XOF · <strong style={{ fontWeight: 600, color: d.overdue ? 'var(--pf-alert)' : 'inherit' }}>{d.text}</strong>
            <span style={{ display: 'block', color: 'var(--pf-muted)' }}>
              {due.manual > 0 ? `${refundFailureText(due.code)} Nothing will retry it.` : 'The refund was started and has not arrived. Check it with the payment processor.'}
            </span>
          </div>
        ) })}
        {rows.length > 3 && <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)', marginTop: '5px' }}>and {rows.length - 3} more</div>}
      </div>
      <Link href="/admin/money#refunds" className="pf-cap pf-cap-primary" style={{ alignSelf: 'center', padding: '9px 16px', textDecoration: 'none', color: '#f4ecdb', fontFamily: 'var(--font-sans)', fontSize: '12px', whiteSpace: 'nowrap' }}>
        Send it and mark it refunded →
      </Link>
    </div>
  )
}
