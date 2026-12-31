'use client'
// Admin: a business's reservations, live, with the same answers the business
// has (confirm or decline a request). Requests waiting come first.
import { useEffect, useState } from 'react'
import { subscribeBookingsByCompany, setBookingStatus } from '@/lib/firestore'
import { formatXOF } from '@/lib/money'
import { bookingSource, sourceLabel } from '@/lib/booking-source'
import { PartyList, useParties } from '@/components/partner/PartyList'
import type { Booking } from '@/lib/schema'
import { Chip, GhostButton, PrimaryButton, Segmented, Spinner } from '@/components/partner/ui'

const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const TONE: Record<string, 'neutral' | 'gold' | 'green' | 'alert'> = { pending: 'gold', confirmed: 'green', completed: 'green', declined: 'alert', cancelled: 'neutral', no_show: 'alert' }
const LABEL: Record<string, string> = { pending: 'Waiting for an answer', confirmed: 'Confirmed', completed: 'Arrived', declined: 'Declined', cancelled: 'Cancelled', no_show: 'No-show' }
const when = (b: Booking) => { const d = (b.scheduledFor as { toDate?: () => Date } | null)?.toDate?.(); return d ? d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' }) : 'No date' }

export default function CompanyReservations({ companyId, providerId }: { companyId: string; providerId: string }) {
  const [rows, setRows] = useState<Booking[] | null>(null)
  const [busy, setBusy] = useState('')
  const [asking, setAsking] = useState('')   // booking id whose decline is being confirmed
  const [error, setError] = useState('')
  const [open, setOpen] = useState('')
  const [source, setSource] = useState<'all' | 'app' | 'web'>('all')
  const parties = useParties(companyId, (rows ?? []).filter((b) => b.id === open))
  useEffect(() => subscribeBookingsByCompany(providerId, companyId, setRows), [providerId, companyId])
  if (!rows) return <Spinner />

  const answer = async (b: Booking, status: 'confirmed' | 'declined') => {
    if (!b.id) return
    setBusy(b.id); setError('')
    try { await setBookingStatus(b.id, status); setAsking('') }
    catch { setError('That did not save. Try again.') }
    setBusy('')
  }
  const listed = rows.filter((b) => source === 'all' || bookingSource(b) === source)
  const waiting = listed.filter((b) => b.status === 'pending')
  const rest = listed.filter((b) => b.status !== 'pending')

  const row = (b: Booking, i: number) => (
    <div key={b.id} style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', padding: '12px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', opacity: busy === b.id ? 0.6 : 1 }}>
      <div style={{ flex: '1 1 14rem', minWidth: 0 }}>
        <div style={{ fontFamily: 'var(--font-sans)', fontSize: '14px', color: 'var(--pf-text)' }}>{b.customerName || 'Guest'} <span style={faint}>· {b.guestCount} {b.guestCount === 1 ? 'guest' : 'guests'}</span></div>
        <div style={faint}>{b.title} · {when(b)}{b.bookingTotal ? ` · ${formatXOF(b.bookingTotal, b.currency)}` : ''}{b.paymentStatus === 'paid' ? ' · paid' : ''}</div>
      </div>
      <Chip tone="neutral">{sourceLabel(bookingSource(b), false)}</Chip>
      {b.seriesId && <Chip tone="neutral">↻ Recurring{b.seriesCount ? ` · ${b.seriesCount} dates` : ''}</Chip>}
      <Chip tone={TONE[b.status] ?? 'neutral'}>{LABEL[b.status] ?? b.status}</Chip>
      {b.status === 'pending' && (asking === b.id ? (
        <>
          <span style={{ ...faint, color: 'var(--pf-alert)' }}>{b.paymentStatus === 'paid' ? 'Decline and refund the guest?' : 'Decline this request?'}</span>
          <GhostButton tone="alert" disabled={!!busy} onClick={() => answer(b, 'declined')}>Yes, decline</GhostButton>
          <GhostButton disabled={!!busy} onClick={() => setAsking('')}>Keep</GhostButton>
        </>
      ) : (
        <>
          <PrimaryButton disabled={!!busy} onClick={() => answer(b, 'confirmed')}>Confirm</PrimaryButton>
          <GhostButton tone="alert" disabled={!!busy} onClick={() => setAsking(b.id!)}>Decline</GhostButton>
        </>
      ))}
      <GhostButton onClick={() => setOpen(open === b.id ? '' : b.id!)}>{open === b.id ? 'Hide guests' : 'Guests'}</GhostButton>
      {open === b.id && parties[b.id!] && <div style={{ flexBasis: '100%' }}><PartyList party={parties[b.id!]} fr={false} /></div>}
    </div>
  )

  return (
    <div style={{ maxWidth: '860px' }}>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '0 0 10px' }}>{error}</p>}
      {rows.length > 0 && <div style={{ display: 'flex', marginBottom: '12px' }}><Segmented label="Booked on" value={source} onChange={setSource} options={[{ id: 'all', label: 'App and website' }, { id: 'app', label: 'App' }, { id: 'web', label: 'Website' }]} /></div>}
      {rows.length === 0 && <p style={faint}>No reservations yet.</p>}
      {waiting.length > 0 && <section className="pf-glass" style={{ borderRadius: '16px', padding: '6px 20px', marginBottom: '16px' }}>{waiting.map(row)}</section>}
      {rest.length > 0 && <section className="pf-glass" style={{ borderRadius: '16px', padding: '6px 20px' }}>{rest.slice(0, 100).map(row)}</section>}
    </div>
  )
}
