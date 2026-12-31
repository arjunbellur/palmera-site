'use client'
import { paymentMethodLabel } from '@/lib/payments'
import { useState } from 'react'
import type { Booking, BookingStatus } from '@/lib/schema'
import { formatAmount, formatDate as dateText, toDate } from '@/lib/money'
import { t, type Locale } from '@/app/partner/i18n'
import { usePartner } from '@/app/partner/PartnerContext'
import { cardShape, eyebrow, Chip, Money, type Tone } from './ui'
import { bookingSource, sourceLabel } from '@/lib/booking-source'
import { refundSummary, refundKindLabel, refundTone } from '@/lib/refunds'

const STATUS: Record<BookingStatus, { key: string; tone: Tone }> = {
  pending: { key: 'f_pending', tone: 'gold' },
  confirmed: { key: 'f_confirmed', tone: 'green' },
  completed: { key: 'f_done', tone: 'neutral' },
  declined: { key: 'st_declined', tone: 'alert' },
  cancelled: { key: 'st_cancelled', tone: 'alert' },
  no_show: { key: 'st_noshow', tone: 'alert' },
}

// A request waiting on the partner shows all three answers on the card:
// Confirm (primary), Suggest another time, and Decline. They used to sit
// in the detail drawer behind "⋯", and partners could not find them (Jordan,
// 2 Dec 2026). Decline asks once more before acting. No-show and everything
// rarer still live in the drawer, reached by tapping the card.
export default function ReservationCard({
  booking: b, locale, compact = false, onAccept, onDecline, onSuggest, onNoShow, onHelp, onOpen, busy, duplicate,
}: {
  booking: Booking
  locale: Locale
  compact?: boolean
  /** Same guest/experience/slot as an earlier booking — the app wrote it twice. */
  duplicate?: boolean
  onAccept?: (b: Booking) => void
  onDecline?: (b: Booking) => void
  /** Open the "suggest another time" form for this request. */
  onSuggest?: (b: Booking) => void
  /** A confirmed booking whose time has passed: the guest never came. */
  onNoShow?: (b: Booking) => void
  /** Open "get help with this booking". */
  onHelp?: (b: Booking) => void
  /** Open the detail view. The info area becomes clickable; buttons still win. */
  onOpen?: (b: Booking) => void
  busy?: boolean
}) {
  const L = (k: string) => t(locale, k)
  const formatDate = (v: unknown, withTime = false) => dateText(v, withTime, locale === 'fr' ? 'fr' : 'en')
  const { atCashout, role } = usePartner()
  // A Manager sees the guest's bill, not what the business earns.
  const full = atCashout || role === 'manager'
  const past = (() => { const d = toDate(b.scheduledFor); return !!d && d.getTime() < Date.now() })()
  // Confirmed + date passed = delivered (interim until auto-completion exists).
  const s = b.status === 'confirmed' && past ? { key: 'f_done_auto', tone: 'neutral' as Tone } : (STATUS[b.status] ?? STATUS.pending)
  const when = toDate(b.scheduledFor)
  const time = when ? when.toLocaleTimeString(locale === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'
  const guestsLabel = `${b.guestCount} ${b.guestCount === 1 ? L('guest') : L('guests')}`
  // An INSTANT listing that's still pending is waiting on the guest's payment,
  // not on the partner (free instant bookings confirm on creation). Don't ask
  // them to approve what the checkout will confirm by itself.
  const awaitingPayment = b.status === 'pending' && b.confirmationType === 'instant'
  const showPrimary = b.status === 'pending' && !awaitingPayment && !!onAccept
  const canNoShow = b.status === 'confirmed' && past && !!onNoShow
  // Decline and no-show ask once more before acting.
  const [asking, setAsking] = useState<null | 'decline' | 'noshow'>(null)
  const quiet: React.CSSProperties = { background: 'transparent', border: 'none', padding: '8px 2px', minHeight: '40px', cursor: 'pointer', color: 'var(--pf-muted)', fontFamily: 'var(--font-sans)', fontSize: '12px', textDecoration: 'underline' }
  const secondary: React.CSSProperties = { flex: '1 1 9rem', minHeight: '40px', padding: '9px 14px', background: 'transparent', border: '1px solid var(--pf-border-strong)', borderRadius: '10px', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1 }
  const danger: React.CSSProperties = { ...secondary, border: '1px solid color-mix(in srgb, var(--pf-alert) 50%, transparent)', color: 'var(--pf-alert)' }

  return (
    <div className="pf-glass" style={{ ...cardShape, padding: compact ? '14px 16px' : '16px 18px' }}>
      <div onClick={() => onOpen?.(b)} style={{ cursor: onOpen ? 'pointer' : 'default' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
        <span style={eyebrow}>{b.title ? '' : ''}{(b as unknown as { category?: string }).category || ''}</span>
        {b.confirmationType === 'instant' && <Chip tone="green">● {L('instant')}</Chip>}
        <Chip tone={awaitingPayment ? 'gold' : s.tone}>{awaitingPayment ? `◷ ${L('await_pay')}` : L(s.key)}</Chip>
        <Chip tone="neutral">{sourceLabel(bookingSource(b), locale === 'fr')}</Chip>
        {b.seriesId && <Chip tone="neutral">↻ {locale === 'fr' ? 'Récurrent' : 'Recurring'}{b.seriesCount ? ` · ${b.seriesCount} dates` : ''}</Chip>}
        {duplicate && <Chip tone="alert">⧉ {L('dup_flag')}</Chip>}
        {b.priceRequest && <Chip tone="gold">✉ {L('price_request')}</Chip>}
        {!!b.ageConfirmed && <Chip tone="neutral">{b.ageConfirmed}+ {L('age_ok')}</Chip>}
        {b.status === 'pending' && b.proposedTime?.status === 'open' && <Chip tone="gold">◷ {L('sug_chip_open')}</Chip>}
        {b.status === 'pending' && b.proposedTime?.status === 'declined' && <Chip tone="alert">✕ {L('sug_chip_declined')}</Chip>}
        {b.payoutAdjustmentNeeded && <Chip tone="alert">{L('split_short')}{b.payoutAdjustment?.uncoveredXof ? ` · ${formatAmount(b.payoutAdjustment.uncoveredXof)}` : ''}</Chip>}
        {!b.payoutAdjustmentNeeded && b.payoutAdjustment?.settled && <Chip tone="neutral">{L('split_settled')}</Chip>}
        {(b.status === 'cancelled' || b.status === 'declined') && (() => {
          const r = refundSummary(b, locale)
          return r.kind === 'unpaid' ? null : <Chip tone={refundTone(r.kind)}>{refundKindLabel(r.kind, locale)}{r.total > 0 ? ` · ${formatAmount(r.total)}` : ''}</Chip>
        })()}
      </div>

      <div style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: compact ? '14.5px' : '15.5px', marginBottom: '3px' }}>{b.title}</div>
      {(b.selections?.length ?? 0) > 0 && (
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-text)', marginBottom: '6px' }}>
          {b.selections.map((x) => `${x.quantity > 1 ? `${x.quantity} × ` : ''}${x.name}`).join(' · ')}
        </div>
      )}
      {!compact && b.customerName && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginBottom: '8px' }}>
          <span style={{ width: '22px', height: '22px', borderRadius: '50%', background: 'var(--pf-green-soft)', color: 'var(--pf-gold)', display: 'grid', placeItems: 'center', fontFamily: 'var(--font-display)', fontSize: '11px', flexShrink: 0 }}>{b.customerName.trim().charAt(0).toUpperCase()}</span>
          <span style={eyebrow}>{b.customerName}</span>
          {(b as { lang?: string }).lang && <span style={{ ...eyebrow, color: 'var(--pf-faint)' }}>{String((b as { lang?: string }).lang).toUpperCase()}</span>}
          {b.payment?.status === 'completed' && <span style={{ ...eyebrow, color: 'var(--pf-faint)' }}>{paymentMethodLabel(b.payment, locale)}</span>}
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-muted)', marginTop: '6px' }}>
        <span>▤ {formatDate(b.scheduledFor)}</span>
        <span>◷ {time}</span>
        <span>◍ {guestsLabel}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--pf-border)' }}>
        <div>
          <div style={eyebrow}>{L(full ? 'client_paid' : 'you_earn')}</div>
          <div style={{ marginTop: '4px' }}><Money amount={formatAmount(full ? b.bookingTotal : b.payoutAmount)} size={compact ? 22 : 26} currency={b.currency || 'XOF'} /></div>
          {atCashout && <div style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)', marginTop: '4px' }}>{L('comm_at_cashout')}</div>}
        </div>
        {!compact && !full && (
          <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)', textAlign: 'right', lineHeight: 1.7 }}>
            <div>{L('total')} {formatAmount(b.bookingTotal)}</div>
            <div>{L('commission')} −{formatAmount(b.commissionAmount)}</div>
          </div>
        )}
      </div>
      </div>

      {awaitingPayment && (
        <p style={{ margin: '12px 0 0', fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)', lineHeight: 1.45 }}>{L('await_pay_note')}</p>
      )}
      {showPrimary && !asking && (
        <div style={{ marginTop: '12px' }}>
          <button onClick={() => !busy && onAccept?.(b)} disabled={busy}
            style={{ width: '100%', minHeight: '40px', padding: '9px 16px', background: 'var(--pf-gold-deep)', border: 'none', borderRadius: '10px', color: '#ebe8db', fontFamily: 'var(--font-sans)', fontSize: '12.5px', letterSpacing: '0.04em', cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1, boxShadow: '0 0 18px rgba(190,154,86,0.28)' }}>
            {L('accept')}
          </button>
          {(onSuggest || onDecline) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
              {onSuggest && <button onClick={() => !busy && onSuggest(b)} disabled={busy} style={secondary}>{b.proposedTime?.status === 'open' ? L('sug_change') : L('sug_btn')}</button>}
              {onDecline && <button onClick={() => !busy && setAsking('decline')} disabled={busy} style={danger}>{L('decline')}</button>}
            </div>
          )}
        </div>
      )}
      {canNoShow && !asking && (
        <div style={{ display: 'flex', marginTop: '12px' }}>
          <button onClick={() => !busy && setAsking('noshow')} disabled={busy} style={danger}>{L('mark_noshow')}</button>
        </div>
      )}
      {asking && (
        <div role="alertdialog" aria-label={asking === 'decline' ? L('decline_yes') : L('mark_noshow')} style={{ marginTop: '12px', padding: '12px', border: '1px solid color-mix(in srgb, var(--pf-alert) 40%, transparent)', borderRadius: '12px' }}>
          <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)', lineHeight: 1.5, margin: '0 0 10px' }}>{asking === 'decline' ? L('decline_q') : L('noshow_q')}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button autoFocus onClick={() => setAsking(null)} disabled={busy} style={secondary}>{asking === 'decline' ? L('decline_keep') : L('cancel_short')}</button>
            <button onClick={() => { if (busy) return; const what = asking; setAsking(null); if (what === 'decline') onDecline?.(b); else onNoShow?.(b) }} disabled={busy} style={{ ...danger, background: 'var(--pf-alert-soft)' }}>{asking === 'decline' ? L('decline_yes') : L('mark_noshow')}</button>
          </div>
        </div>
      )}
      {!compact && (onOpen || onHelp) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 18px', marginTop: '6px' }}>
          {onOpen && <button onClick={() => onOpen(b)} style={quiet}>{L('details')}</button>}
          {onHelp && <button onClick={() => onHelp(b)} style={quiet}>{L('help_short')}</button>}
        </div>
      )}
    </div>
  )
}
