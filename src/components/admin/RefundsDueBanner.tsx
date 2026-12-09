'use client'
// Shown at the top of every admin page while a guest's refund has not gone
// back. Deliberately not dismissible: it leaves when the refund is marked as
// sent on Money, and not before.
import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { formatAmount } from '@/lib/money'
import { refundFailureText } from '@/lib/refunds'
import type { RefundDueRow } from '@/lib/use-refunds-due'

const waited = (since: number | null) => {
  if (!since) return ''
  const h = Math.max(0, Math.round((Date.now() - since) / 3600_000))
  return h < 1 ? 'under an hour' : h < 48 ? `${h} hour${h === 1 ? '' : 's'}` : `${Math.round(h / 24)} days`
}

export function RefundsDueBanner({ rows, total }: { rows: RefundDueRow[]; total: number }) {
  if (rows.length === 0) return null
  const one = rows.length === 1
  return (
    <div role="alert" style={{ marginBottom: '18px', padding: '14px 16px', borderRadius: '16px', border: '1px solid var(--pf-alert)', background: 'var(--pf-alert-soft)', display: 'flex', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
      <span style={{ color: 'var(--pf-alert)', lineHeight: 0, marginTop: '2px', flexShrink: 0 }}><AlertTriangle size={18} strokeWidth={1.75} /></span>
      <div style={{ flex: '1 1 12rem', minWidth: 0 }}>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: '13.5px', fontWeight: 600, color: 'var(--pf-head)' }}>
          {one ? 'A refund has not reached the guest' : `${rows.length} refunds have not reached the guests`} · {formatAmount(total)} XOF
        </div>
        {rows.slice(0, 3).map(({ b, due }) => (
          <div key={b.id} style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-text)', marginTop: '5px', lineHeight: 1.45 }}>
            <strong style={{ fontWeight: 600 }}>{b.title || 'Booking'}</strong> · {b.customerName || 'guest'} · {formatAmount(due.total)} XOF{due.since ? ` · waiting ${waited(due.since)}` : ''}
            <span style={{ display: 'block', color: 'var(--pf-muted)' }}>
              {due.manual > 0 ? `${refundFailureText(due.code)} Nothing will retry it.` : 'The refund was started and has not arrived. Check it with the payment processor.'}
            </span>
          </div>
        ))}
        {rows.length > 3 && <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)', marginTop: '5px' }}>and {rows.length - 3} more</div>}
      </div>
      <Link href="/admin/money#refunds" className="pf-cap pf-cap-primary" style={{ alignSelf: 'center', padding: '9px 16px', textDecoration: 'none', color: '#f4ecdb', fontFamily: 'var(--font-sans)', fontSize: '12px', whiteSpace: 'nowrap' }}>
        Send it and mark it refunded →
      </Link>
    </div>
  )
}
