'use client'
// Ticket QR scanner (door check-in). Reads the guest's reservation QR with
// the phone camera, finds the booking in the partner's live list, and offers
// one tap: check in → status 'completed' (the delivery event that makes the
// money payable). Native BarcodeDetector where available; jsQR fallback
// (Safari). Accepts a raw booking id (bk-XXXXXXXX) or any URL containing one.
import { useEffect, useRef, useState } from 'react'
import type { Booking, EventOrder, Experience, Option } from '@/lib/schema'
import { getExperience, getOptions } from '@/lib/firestore'
import { ticketSummary, lineText, type TicketTag } from '@/lib/ticket-summary'
import { formatAmount, formatDate, toDate } from '@/lib/money'
import { Chip, PrimaryButton, GhostButton, eyebrow } from './ui'
import { t, type Locale } from '@/app/partner/i18n'
import { X, ScanLine, CheckCheck } from 'lucide-react'

/** The app's ticket payload: palmera://checkin?booking=bk-…&exp=…&guest=…
 *  (per-guest tickets). Bare booking ids are accepted as a fallback. */
const parseTicket = (raw: string): { bookingId: string | null; guestId: string | null } => {
  try {
    if (raw.includes('checkin')) {
      const u = new URL(raw)
      return { bookingId: u.searchParams.get('booking'), guestId: u.searchParams.get('guest') }
    }
  } catch { /* not a URL */ }
  return { bookingId: raw.match(/bk-[A-Za-z0-9]{6,12}/i)?.[0] ?? null, guestId: null }
}

/** An order's code: palmera://order?id=<event_orders id>. */
const parseOrder = (raw: string): string | null => {
  try { if (raw.startsWith('palmera://order')) return new URL(raw).searchParams.get('id') } catch { /* not a URL */ }
  return null
}

export default function TicketScanner({ bookings, locale, onCheckIn, onClose, orders = [], onServe, openBookingId }: {
  /** Open straight on this booking: the door found the guest by name. */
  openBookingId?: string | null
  orders?: EventOrder[]
  onServe?: (o: EventOrder) => Promise<void>
  bookings: Booking[]
  locale: Locale
  onCheckIn: (b: Booking, guestId: string | null) => Promise<void>
  onClose: () => void
}) {
  const L = (k: string) => t(locale, k)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [manual, setManual] = useState('')
  const [hit, setHit] = useState<{ raw: string; booking: Booking | null; guestId: string | null; orderId?: string | null } | null>(() => {
    const b = openBookingId ? bookings.find((x) => x.id === openBookingId) : null
    return b ? { raw: b.id!, booking: b, guestId: null } : null
  })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  // The scanned booking's listing: says which picks are tables or tickets.
  const [listing, setListing] = useState<Experience | null>(null)
  const [options, setOptions] = useState<Option[]>([])
  const hitExp = hit?.booking?.experienceId || ''
  useEffect(() => {
    setListing(null); setOptions([])
    if (!hitExp) return
    let live = true
    getExperience(hitExp).then((e) => { if (live) setListing(e) }).catch(() => {})
    getOptions(hitExp).then((o) => { if (live) setOptions(o) }).catch(() => {})
    return () => { live = false }
  }, [hitExp])

  // Camera + decode loop. Stops while a result card is showing.
  useEffect(() => {
    if (hit) return
    let stream: MediaStream | null = null
    let raf = 0
    let stopped = false
    const canvas = document.createElement('canvas')
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
        const video = videoRef.current!
        video.srcObject = stream
        await video.play()
        type BD = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
        const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BD }).BarcodeDetector
        const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null
        const jsQR = detector ? null : (await import('jsqr')).default
        const tick = async () => {
          if (stopped || !videoRef.current) return
          try {
            if (detector) {
              const codes = await detector.detect(videoRef.current)
              if (codes[0]?.rawValue) return found(codes[0].rawValue)
            } else if (jsQR && videoRef.current.videoWidth) {
              canvas.width = videoRef.current.videoWidth; canvas.height = videoRef.current.videoHeight
              const ctx = canvas.getContext('2d', { willReadFrequently: true })!
              ctx.drawImage(videoRef.current, 0, 0)
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const code = jsQR(img.data, img.width, img.height)
              if (code?.data) return found(code.data)
            }
          } catch { /* keep scanning */ }
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      } catch {
        setError(L('scan_no_camera'))
      }
    })()
    const found = (raw: string) => {
      const orderId = parseOrder(raw)
      if (orderId) { setHit({ raw, booking: null, guestId: null, orderId }); if (navigator.vibrate) navigator.vibrate(80); return }
      const { bookingId, guestId } = parseTicket(raw)
      const booking = bookingId ? bookings.find(b => b.id?.toLowerCase() === bookingId.toLowerCase()) ?? null : null
      setHit({ raw, booking, guestId })
      if (navigator.vibrate) navigator.vibrate(80)
    }
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hit, bookings])

  const submitManual = () => {
    const { bookingId, guestId } = parseTicket(manual.trim())
    const id = bookingId || manual.trim()
    if (!id) return
    setHit({ raw: manual.trim(), booking: bookings.find(b => b.id?.toLowerCase() === id.toLowerCase()) ?? null, guestId })
  }

  const checkIn = async (b: Booking) => {
    setBusy(true)
    try { await onCheckIn(b, hit?.guestId ?? null); setDone(true) } catch { setError(L('scan_checkin_err')) }
    setBusy(false)
  }

  // An order code: looked up live, so a second scan shows it as served.
  const order = hit?.orderId ? orders.find((o) => o.id === hit.orderId) ?? null : null
  const serve = async (o: EventOrder) => {
    if (!onServe) return
    setBusy(true)
    try { await onServe(o); setDone(true) } catch { setError(L('scan_checkin_err')) }
    setBusy(false)
  }
  const b = hit?.booking
  const when = b ? toDate(b.scheduledFor) : null
  const guestSeen = !!(b && hit?.guestId && (b.checkedInGuests || []).includes(hit.guestId))
  // Per-guest tickets: a completed booking is only "used" for a guest whose
  // ticket was already scanned (or for a no-guest code scanned twice).
  const sum = b ? ticketSummary(b, { groups: listing?.optionGroups, isEvent: listing ? !!listing.eventDate : true, orders, options }) : null
  // One ticket cannot let in more people than the booking paid for.
  const full = !!(b && sum && hit?.guestId && !guestSeen && b.status === 'completed' && sum.checkedIn >= sum.groupSize)
  const verdict: 'ok' | 'used' | 'bad' | 'unknown' | 'order' | null = !hit ? null
    : hit.orderId ? (order ? 'order' : 'unknown')
    : !b ? 'unknown'
    : b.status === 'confirmed' ? 'ok'
    : b.status === 'completed' ? (hit.guestId && !guestSeen && !full ? 'ok' : 'used')
    : 'bad'

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'var(--pf-scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <div role="dialog" aria-modal="true" aria-label={L('scan_title')} onClick={e => e.stopPropagation()} className="pf-glass" style={{ width: 'min(26rem, 100%)', borderRadius: '18px', padding: '18px', maxHeight: '90dvh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <span style={{ ...eyebrow, display: 'inline-flex', alignItems: 'center', gap: '8px' }}><ScanLine size={13} strokeWidth={1.75} /> {L('scan_title')}</span>
          <button onClick={onClose} aria-label="Close" style={{ background: 'transparent', border: 'none', color: 'var(--pf-faint)', cursor: 'pointer', width: '40px', height: '40px', display: 'grid', placeItems: 'center' }}><X size={16} strokeWidth={1.75} /></button>
        </div>

        {!hit && (
          <>
            <div style={{ borderRadius: '14px', overflow: 'hidden', background: '#000', aspectRatio: '4 / 3', display: 'grid', placeItems: 'center' }}>
              {error
                ? <p style={{ color: 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', padding: '0 18px', textAlign: 'center' }}>{error}</p>
                : <video ref={videoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
            </div>
            <p style={{ fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-faint)', margin: '10px 0' }}>{L('scan_hint')}</p>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input value={manual} onChange={e => setManual(e.target.value)} onKeyDown={e => e.key === 'Enter' && submitManual()} placeholder="bk-XXXXXXXX"
                style={{ flex: 1, padding: '10px 12px', minHeight: '40px', borderRadius: '10px', border: '1px solid var(--pf-border)', background: 'var(--pf-bg)', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '13px' }} />
              <GhostButton onClick={submitManual}>{L('scan_lookup')}</GhostButton>
            </div>
          </>
        )}

        {hit && (
          <div>
            {(verdict === 'ok' || verdict === 'used' || verdict === 'bad') && b && sum && (() => {
              const fr = locale === 'fr'
              const tone = verdict === 'ok' ? { c: 'var(--pf-success)', bd: 'color-mix(in srgb, var(--pf-success) 55%, transparent)', bg: 'color-mix(in srgb, var(--pf-success) 10%, transparent)' }
                : verdict === 'used' ? { c: 'var(--pf-gold)', bd: 'rgba(190,154,86,0.55)', bg: 'var(--pf-gold-soft)' }
                : { c: 'var(--pf-alert)', bd: 'color-mix(in srgb, var(--pf-alert) 55%, transparent)', bg: 'var(--pf-alert-soft)' }
              const head = done ? (fr ? 'ENTRÉE VALIDÉE' : 'CHECKED IN')
                : verdict === 'ok' ? (fr ? 'VALIDE' : 'VALID')
                : verdict === 'used' ? (full ? (fr ? 'GROUPE COMPLET' : 'GROUP FULL') : (fr ? 'DÉJÀ UTILISÉ' : 'ALREADY USED'))
                : (fr ? 'NON VALIDE' : 'NOT VALID')
              const others = sum.groupSize - 1
              const who = `${b.customerName || (fr ? 'Invité' : 'Guest')}${others > 0 ? ` + ${others} ${fr ? (others > 1 ? 'invités' : 'invité') : (others > 1 ? 'guests' : 'guest')}` : ''}`
              const typeText = sum.kind === 'table' || sum.kind === 'ticket' ? sum.typeLabel : sum.kind === 'entry' ? (fr ? 'Entrée seule' : 'Entry only') : (fr ? 'Réservation' : 'Reservation')
              const TAG: Record<TicketTag, { label: string; bg: string; fg: string }> = {
                table: { label: 'Table', bg: '#b8893a', fg: '#1a1408' },
                entry: { label: fr ? 'Entrée seule' : 'Entry only', bg: '#5d6b66', fg: '#f4f1e8' },
                drinks: { label: fr ? 'Boissons à volonté' : 'Unlimited drinks', bg: '#2f8f9d', fg: '#f2fbfc' },
              }
              const paidText = { paid: fr ? 'Payé' : 'Paid', free: fr ? 'Gratuit' : 'Free', unpaid: fr ? 'NON PAYÉ' : 'NOT PAID', refunded: fr ? 'REMBOURSÉ' : 'REFUNDED', venue: fr ? 'À payer sur place' : 'Pay at the venue',
                part: fr ? `Payé en partie (${sum.paidShares?.paid}/${sum.paidShares?.of})` : `Part paid (${sum.paidShares?.paid} of ${sum.paidShares?.of})` }[sum.paid]
              const paidBad = sum.paid === 'unpaid' || sum.paid === 'refunded' || sum.paid === 'part'
              const inNow = done ? Math.min(sum.groupSize, hit?.guestId ? sum.checkedIn + (guestSeen ? 0 : 1) : sum.groupSize) : sum.checkedIn
              const label: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)', flex: '0 0 5.2rem' }
              const val: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '14.5px', color: 'var(--pf-text)', flex: 1, minWidth: 0 }
              const rowS: React.CSSProperties = { display: 'flex', gap: '10px', alignItems: 'baseline', padding: '7px 0', borderTop: '1px solid var(--pf-border)' }
              return (
                <div style={{ border: `1.5px solid ${tone.bd}`, background: tone.bg, borderRadius: '14px', padding: '16px' }}>
                  <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '10px', color: tone.c, fontFamily: 'var(--font-sans)', fontWeight: 800, fontSize: '26px', letterSpacing: '0.02em', lineHeight: 1.1 }}>
                    {done && <CheckCheck size={28} strokeWidth={2.2} />}{head}
                  </div>
                  {verdict === 'bad' && <p style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-alert)', fontSize: '13px', margin: '6px 0 0' }}>{L(`st_${b.status}` as string) || b.status}: {L('scan_not_valid')}</p>}
                  {verdict === 'used' && !full && b.checkedInAt && <p style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-muted)', fontSize: '12.5px', margin: '6px 0 0' }}>{formatDate(b.checkedInAt, true)}</p>}
                  {sum.wristbands.map((wb, n) => {
                    const key = wb.colour.toLowerCase()
                    const hex: Record<string, [string, string]> = { white: ['#ffffff', '#111111'], blue: ['#2f6fed', '#ffffff'], gold: ['#bb9332', '#111111'] }
                    const [bg, fg] = hex[key] || ['var(--pf-head)', 'var(--pf-bg, #fff)']
                    const word = fr ? ({ white: 'BLANC', blue: 'BLEU', gold: 'OR' } as Record<string, string>)[key] || wb.colour.toUpperCase() : wb.colour.toUpperCase()
                    return (
                      <div key={n} style={{ background: bg, color: fg, border: '2px solid rgba(0,0,0,0.25)', borderRadius: '12px', padding: '14px 16px', margin: '12px 0 0', fontFamily: 'var(--font-sans)' }}>
                        <div style={{ fontWeight: 800, fontSize: '24px', letterSpacing: '0.04em', lineHeight: 1.1 }}>{fr ? `BRACELET ${word}` : `${word} WRISTBAND`}{wb.quantity > 1 ? ` ×${wb.quantity}` : ''}</div>
                        <div style={{ fontSize: '12.5px', opacity: 0.8, marginTop: '3px' }}>{wb.name}</div>
                      </div>
                    )
                  })}
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', margin: '12px 0 10px' }}>
                    {sum.tags.map((tg) => <span key={tg} style={{ background: TAG[tg].bg, color: TAG[tg].fg, fontFamily: 'var(--font-sans)', fontWeight: 700, fontSize: '12px', padding: '5px 11px', borderRadius: '999px' }}>{TAG[tg].label}</span>)}
                  </div>
                  <p style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-muted)', fontSize: '12.5px', margin: '0 0 2px' }}>{b.title}{when ? ` · ${formatDate(when)} · ${when.toLocaleTimeString(fr ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
                  <p style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-head)', fontSize: '19px', margin: '0 0 10px' }}>{who}</p>
                  <div style={rowS}><span style={label}>{fr ? 'Billet' : 'Ticket'}</span><span style={{ ...val, fontWeight: 600 }}>{typeText}</span></div>
                  <div style={rowS}><span style={label}>{fr ? 'Suppléments' : 'Add-ons'}</span>
                    <span style={val}>{sum.addOns.length + sum.ordered.length === 0 ? (fr ? 'Aucun supplément' : 'No add-ons') : (<>
                      {sum.addOns.map((a, n) => <span key={`a${n}`} style={{ display: 'block' }}>{a.name}{a.price > 0 ? ` (${formatAmount(a.price)})` : ''}{a.quantity > 1 ? ` ×${a.quantity}` : ''}</span>)}
                      {sum.ordered.map((a, n) => <span key={`o${n}`} style={{ display: 'block' }}>{lineText(a)} <span style={{ color: 'var(--pf-faint)', fontSize: '12px' }}>· {fr ? (a.served ? 'servi' : 'commandé sur place') : (a.served ? 'served' : 'ordered at the event')}</span></span>)}
                    </>)}</span>
                  </div>
                  <div style={rowS}><span style={label}>{fr ? 'Paiement' : 'Payment'}</span><span style={{ ...val, fontWeight: 700, color: paidBad ? 'var(--pf-alert)' : 'var(--pf-text)' }}>{paidText}{b.bookingTotal > 0 ? ` · ${formatAmount(b.bookingTotal)}` : ''}</span></div>
                  <div style={rowS}><span style={label}>{fr ? 'Entrés' : 'Checked in'}</span><span style={{ ...val, fontWeight: 700 }}>{inNow}/{sum.groupSize}</span></div>
                  {verdict === 'ok' && !done && (
                    <div style={{ marginTop: '14px' }}><PrimaryButton fullWidth disabled={busy} onClick={() => checkIn(b)}>{busy ? '…' : L('scan_checkin')}</PrimaryButton></div>
                  )}
                </div>
              )
            })()}
            {verdict === 'order' && order && (() => {
              const paid = order.paymentStatus === 'paid'
              const servedAlready = order.status === 'served' && !done
              const fr = locale === 'fr'
              return (
                <div style={{ border: `1px solid ${paid && !servedAlready ? 'color-mix(in srgb, var(--pf-success) 50%, transparent)' : 'rgba(190,154,86,0.5)'}`, background: paid && !servedAlready ? 'color-mix(in srgb, var(--pf-success) 8%, transparent)' : 'var(--pf-gold-soft)', borderRadius: '14px', padding: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-head)', fontSize: '16px' }}>{order.customerName || '—'}</span>
                    <Chip tone={done ? 'green' : servedAlready ? 'gold' : paid ? 'green' : 'alert'}>{done ? (fr ? 'Servi' : 'Served') : servedAlready ? (fr ? 'Déjà servi' : 'Already served') : paid ? (fr ? 'Payé' : 'Paid') : (fr ? 'Non payé' : 'Not paid')}</Chip>
                  </div>
                  <p style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-text)', fontSize: '14px', margin: 0 }}>{(order.items || []).map((i) => (i.quantity > 1 ? `${i.name} ×${i.quantity}` : i.name)).join(', ')}</p>
                  {paid && !servedAlready && !done && onServe && (
                    <div style={{ marginTop: '14px' }}><PrimaryButton fullWidth disabled={busy} onClick={() => serve(order)}>{busy ? '…' : fr ? 'Marquer servi' : 'Mark served'}</PrimaryButton></div>
                  )}
                </div>
              )
            })()}
            {verdict === 'unknown' && (
              <div style={{ border: '1px solid var(--pf-border-strong)', borderRadius: '14px', padding: '16px' }}>
                <Chip tone="neutral">{L('scan_unknown')}</Chip>
                <p style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-faint)', fontSize: '11.5px', margin: '10px 0 0', wordBreak: 'break-all' }}>{hit.raw.slice(0, 120)}</p>
              </div>
            )}
            {error && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-alert)', margin: '10px 0 0' }}>{error}</p>}
            <div style={{ marginTop: '12px', display: 'flex', gap: '8px' }}>
              <GhostButton onClick={() => { setHit(null); setDone(false); setError('') }}>{L('scan_again')}</GhostButton>
              <GhostButton onClick={onClose}>{L('help_cancel')}</GhostButton>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
