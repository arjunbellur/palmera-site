// Event-driven booking emails — the PRIMARY path since 2026-10-25.
//
// The app's `onBookingWritten` function posts `{ bookingId, event }` here on
// real transitions (contract: docs/app-notify-event-contract.md). We load the
// booking, decide who hears about it, render from email-templates.ts, send
// through Resend and record `email_log/{bookingId}_{event}_{recipient}` plus
// a `notified.{event}_{recipient}` stamp on the booking. Partners also get
// the new-booking and cancellation news on WhatsApp (lib/whatsapp.ts, slot
// `…_partner_wa`), independently of the mail. The scheduled poll
// (/api/notify/bookings) is now only a backstop keyed on those stamps.
//
// Idempotent: a terminal log row for the slot → `{ ok, skipped }`, so the
// function may retry freely. One bad send never 500s: the failure is logged
// on the slot (`kind: 'send_failed'`) and reported in a 200.
//
//   POST /api/notify/event          Authorization: Bearer <NOTIFY_SECRET>
//   POST /api/notify/event?dry=1    decide + render, send and write nothing
//
// Body: { bookingId, event, lang?, uid? } — `lang` is the member's app
// language (the mail is written in it), `uid` the guest for
// 'attendee_joined'. Partners get their Settings → Notifications language.
import { guestKey } from '@/lib/guest-key'
import { NextRequest, NextResponse, after } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { sendEmail } from '@/lib/email'
import { renderBookingEmail, maskEmail, type BookingEmailKind, type BookingCtx } from '@/lib/email-templates'
import {
  NOTIFY_EVENTS, type NotifyEvent,
  bearerMatches, isRealBooking, isUnpaidCheckoutStub, logIsTerminal,
  memberAddress, memberMailAllowed, partnerAddress, partnerOptedOut, memberLang, partnerLang,
} from '@/lib/notify'
import { sweepMobileMoney } from '@/lib/web-pay-server'
import { alertRefundsDue } from '@/lib/refund-alerts'
import { refundOutcome } from '@/lib/refunds'
import { applyCommission } from '@/lib/commission-server'
import { alertPartnerWhatsApp, alertStaffWhatsApp, alertAllBookingsWhatsApp, alertWatchersWhatsApp, type WaKind, type WaResult } from '@/lib/whatsapp'

export const dynamic = 'force-dynamic'
// Room for the delayed refund check below (it waits, then reads).
export const maxDuration = 60

/** How long after a decline or cancellation we look at the refund: the app
 *  attempts it right after reporting the status change, so the outcome is
 *  on the booking within seconds. */
const REFUND_CHECK_DELAY_MS = 25_000

type Doc = FirebaseFirestore.DocumentData
type Recipient = 'partner' | 'member' | 'attendee'

interface Job { recipient: Recipient; kind: BookingEmailKind }
interface Result { recipient: Recipient; kind: BookingEmailKind; to?: string; sent?: boolean; skipped?: string; failed?: string }

/** The partner mails that also go out on WhatsApp (the reminder is sent by
 *  the scheduled check; a refund notice stays email only). */
const WHATSAPP_FOR: Partial<Record<BookingEmailKind, WaKind>> = {
  partner_new_pending: 'request',
  partner_new_confirmed: 'confirmed',
  partner_cancelled_by_member: 'cancelled',
}

/** Which mails an event produces, given the booking as it is NOW. The
 *  status is re-checked rather than trusted from the caller: a late or
 *  replayed 'confirmed' for a booking that is already cancelled sends
 *  nothing. */
function jobsFor(event: NotifyEvent, b: Doc): { jobs: Job[]; skipped?: string } {
  switch (event) {
    case 'created':
      if (isUnpaidCheckoutStub(b)) return { jobs: [], skipped: 'unpaid checkout stub' }
      if (b.status === 'pending') return { jobs: [{ recipient: 'partner', kind: 'partner_new_pending' }] }
      if (b.status === 'confirmed') return { jobs: [{ recipient: 'partner', kind: 'partner_new_confirmed' }] }
      return { jobs: [], skipped: `status is ${b.status}` }
    case 'confirmed':
      if (b.status !== 'confirmed' && b.status !== 'completed') return { jobs: [], skipped: `status is ${b.status}` }
      return { jobs: [{ recipient: 'member', kind: 'member_confirmed' }] }
    case 'declined':
      if (b.status !== 'declined') return { jobs: [], skipped: `status is ${b.status}` }
      return { jobs: [{ recipient: 'member', kind: 'member_declined' }] }
    case 'cancelled':
      if (b.status !== 'cancelled') return { jobs: [], skipped: `status is ${b.status}` }
      return { jobs: [{ recipient: 'partner', kind: 'partner_cancelled_by_member' }, { recipient: 'member', kind: 'member_cancelled' }] }
    case 'refunded': {
      // `refundState` first: `status` already reads 'refunded' while a
      // mobile-money refund is only in progress, and still does if it fails.
      const settled = refundOutcome(b.payment) === 'refunded'
      if (!settled) return { jobs: [], skipped: 'refund not settled on payment receipt' }
      return { jobs: [{ recipient: 'partner', kind: 'partner_refund_issued' }] }
    }
    case 'payment_received':
      // Only while the partner still has to answer — once confirmed, the
      // confirmation mail says everything this one would.
      if (b.payment?.status !== 'completed') return { jobs: [], skipped: 'payment not completed' }
      if (b.status !== 'pending') return { jobs: [], skipped: `status is ${b.status}` }
      return { jobs: [{ recipient: 'member', kind: 'member_payment_received' }] }
    case 'refund_failed':
      // No booking mail: the admins are told, in POST, before we get here.
      return { jobs: [], skipped: 'admin alert only' }
    case 'attendee_joined':
      // A guest joined a live booking; the host's booking must itself be
      // mailable (paid, or a free reservation) before any guest hears of it.
      if (b.status !== 'pending' && b.status !== 'confirmed') return { jobs: [], skipped: `status is ${b.status}` }
      return { jobs: [{ recipient: 'attendee', kind: 'member_attendee_joined' }] }
  }
}

/** The guest really is on this booking's roster, per the invites the app
 *  keeps: an invitation from the host they accepted, or a join request the
 *  host accepted. Trusting the uid alone would let a replayed call mail
 *  anyone. */
async function attendeeOnRoster(db: FirebaseFirestore.Firestore, bookingId: string, b: Doc, uid: string): Promise<boolean> {
  const host = String(b.customerId || '')
  if (!host || uid === host) return false
  const inv = db.collection('invites').where('bookingId', '==', bookingId).where('status', '==', 'accepted')
  const [asInvitee, asRequester] = await Promise.all([
    inv.where('inviteeId', '==', uid).limit(5).get(),
    inv.where('inviterId', '==', uid).limit(5).get(),
  ])
  if (asInvitee.docs.some(d => String(d.data().inviterId || '') === host && d.data().type !== 'share')) return true
  return asRequester.docs.some(d => d.data().type === 'join_request' && String(d.data().inviteeId || '') === host)
}

export async function POST(req: NextRequest) {
  if (!bearerMatches(req.headers.get('authorization'), process.env.NOTIFY_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const dry = req.nextUrl.searchParams.get('dry') === '1'
  const body = await req.json().catch(() => null) as { bookingId?: unknown; event?: unknown; lang?: unknown; uid?: unknown } | null
  const bookingId = typeof body?.bookingId === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(body.bookingId) ? body.bookingId : null
  const event = (NOTIFY_EVENTS as readonly string[]).includes(String(body?.event)) ? body!.event as NotifyEvent : null
  if (!bookingId || !event) return NextResponse.json({ ok: false, error: 'bad request: { bookingId, event } required' }, { status: 400 })
  const requestedLang = typeof body?.lang === 'string' ? body.lang : undefined
  const attendeeUid = typeof body?.uid === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(body.uid) ? body.uid : null
  if (event === 'attendee_joined' && !attendeeUid) return NextResponse.json({ ok: false, error: 'bad request: attendee_joined needs { uid }' }, { status: 400 })

  if (!dry) after(() => sweepMobileMoney().catch(() => {})) // a web Wave / Orange Money payment whose call to us was lost

  // A refund the processor did not send: tell the admins now. The alert
  // reads the bookings itself, so a replayed or wrong call sends nothing.
  if (event === 'refund_failed') {
  try {
      const refunds = await alertRefundsDue(adminDb(), { dry })
      return NextResponse.json({ ok: true, dry, bookingId, event, refunds })
    } catch (e) {
      console.error('notify/event refund alert failed:', e)
      const reason = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200)
      return NextResponse.json({ ok: false, error: 'notify failed', reason }, { status: 500 })
    }
  }
  // A decline or cancellation is followed by a refund attempt. Look at how
  // it ended once the response has gone, so a failed one reaches the admins
  // in under a minute instead of at the next scheduled poll.
  if (!dry && (event === 'declined' || event === 'cancelled')) {
    after(async () => {
      await new Promise((r) => setTimeout(r, REFUND_CHECK_DELAY_MS))
      await alertRefundsDue(adminDb()).catch((e) => console.error('delayed refund check failed', bookingId, e))
    })
  }

  try {
    const db = adminDb()
    const bookingRef = db.collection('bookings').doc(bookingId)
    // The business's own commission, before anything else reads the money
    // (Dec 21 #75). On its own try: it must never cost a message.
    const commission = await applyCommission(db, bookingId, { dry }).catch((e) => { console.error('commission failed', bookingId, e); return { changed: false, why: 'failed' } })
    if (commission.why === 'no rate set') console.warn('no commission rate set for the business of', bookingId)
    const bookingSnap = await bookingRef.get()
    if (!bookingSnap.exists) return NextResponse.json({ ok: false, error: 'booking not found' }, { status: 404 })
    const b = bookingSnap.data() as Doc
    if (!isRealBooking(b)) return NextResponse.json({ ok: true, bookingId, event, skipped: 'not a v3.3 booking' })

    const { jobs, skipped } = jobsFor(event, b)
    if (jobs.length === 0) return NextResponse.json({ ok: true, dry, bookingId, event, skipped })

    // One log slot per (booking, event, recipient); a guest's slot carries their uid.
    const slot = (recipient: Recipient) => recipient === 'attendee' ? `attendee_${attendeeUid}` : recipient
    const logRef = (recipient: Recipient) => db.collection('email_log').doc(`${bookingId}_${event}_${slot(recipient)}`)
    const [provSnap, coSnap, hostSnap, guestSnap, ...logSnaps] = await db.getAll(
      db.collection('providers').doc(String(b.providerId)),
      db.collection('companies').doc(String(b.companyId || '_')),
      db.collection('profiles').doc(String(b.customerId || '_')),
      db.collection('profiles').doc(attendeeUid || '_'),
      ...jobs.map(j => logRef(j.recipient)),
    )
    const provider = provSnap.exists ? provSnap.data() : undefined
    const company = coSnap.exists ? coSnap.data() : undefined
    const hostProfile = hostSnap.exists ? hostSnap.data() : undefined
    const guestProfile = guestSnap.exists ? guestSnap.data() : undefined
    const companyName = company?.name || b.provider || 'votre établissement'
    // Each recipient reads the mail in their own language.
    const ctxFor = (recipient: Recipient): BookingCtx => ({
      id: bookingId, b, companyName,
      lang: recipient === 'partner' ? partnerLang(provider) : recipient === 'member' ? memberLang(hostProfile, requestedLang) : memberLang(guestProfile, requestedLang),
      hostName: hostProfile?.name || b.customerName || undefined,
      attendeeName: guestProfile?.name || undefined,
    })

    const results: Result[] = []
    const whatsapp: WaResult[] = []
    const stamps: Record<string, FieldValue> = {}  // nested under `notified`
    const log = async (recipient: Recipient, data: Doc) => {
      if (dry) return
      await logRef(recipient).set({ ...data, event, bookingId, title: b.title ?? null, party: `${guestKey(b)}__${b.experienceId}__${b.scheduledFor?.toMillis?.() ?? ''}`, sentAt: new Date(), ...(recipient === 'attendee' ? { uid: attendeeUid } : {}) })
    }
    /** A guest's address: the verified sign-in email first, the profile's second. */
    const attendeeAddress = async (): Promise<string | null> => {
      let to = ''
      try {
        const { getAuth } = await import('firebase-admin/auth')
        to = String((await getAuth().getUser(attendeeUid!)).email || '')
      } catch { /* no auth user, or auth unavailable — fall through */ }
      if (!to) to = String(guestProfile?.email || '')
      return to.includes('@') ? to.trim() : null
    }

    for (const [i, job] of jobs.entries()) {
      // WhatsApp first and on its own slot: it has its own switch, and a
      // retry after the mail went must still be able to send it.
      const wa = job.recipient === 'partner' ? WHATSAPP_FOR[job.kind] : undefined
      if (wa) {
        whatsapp.push(await alertPartnerWhatsApp(db, {
          bookingId, b, kind: wa, slot: `${bookingId}_${event}_partner_wa`, provider, company,
          onlyIfAnnounced: wa === 'cancelled', dry,
        }))
        // Palmera's own copy of every new reservation (Admin > Notifications).
        if (event === 'created' && (wa === 'request' || wa === 'confirmed')) whatsapp.push(...await alertWatchersWhatsApp(db, { bookingId, b, kind: wa, company, dry }))
        // The venue's "All bookings" contacts: what its own contact gets (Dec 21 #53).
        if (wa !== 'reminder') whatsapp.push(...await alertAllBookingsWhatsApp(db, { bookingId, b, kind: wa, company, provider, companyId: String(b.companyId || ''), dry }))
        // The venue's bartenders and waiters: tables and drinks (Dec 19 #47).
        if (event === 'created' && (wa === 'request' || wa === 'confirmed')) whatsapp.push(...await alertStaffWhatsApp(db, { bookingId, b, company, companyId: String(b.companyId || ''), dry }))
      }
      const existing = logSnaps[i]?.exists ? logSnaps[i].data() : undefined
      if (logIsTerminal(existing)) { results.push({ ...job, skipped: 'already sent' }); continue }

      let to: string | null
      if (job.recipient === 'partner') {
        if (partnerOptedOut(provider)) {
          await log('partner', { kind: 'opted_out' })
          results.push({ ...job, skipped: 'partner opted out' }); continue
        }
        to = partnerAddress(provider, company)
        if (!to) { await log('partner', { kind: 'skipped', reason: 'no partner email' }); results.push({ ...job, skipped: 'provider and company have no email' }); continue }
      } else if (job.recipient === 'attendee') {
        if (!memberMailAllowed(b)) {
          await log('attendee', { kind: 'skipped', reason: 'host booking unpaid and not a reservation' })
          results.push({ ...job, skipped: 'guest mail only when the host booking is paid or a free reservation' }); continue
        }
        if (!(await attendeeOnRoster(db, bookingId, b, attendeeUid!))) {
          await log('attendee', { kind: 'skipped', reason: 'not on the roster' })
          results.push({ ...job, skipped: 'no accepted invite for this guest on this booking' }); continue
        }
        to = await attendeeAddress()
        if (!to) { await log('attendee', { kind: 'skipped', reason: 'no guest email' }); results.push({ ...job, skipped: 'guest has no email' }); continue }
      } else {
        if (!memberMailAllowed(b)) {
          await log('member', { kind: 'skipped', reason: 'unpaid and not a reservation' })
          results.push({ ...job, skipped: 'member mail only after a completed payment or on a free reservation' }); continue
        }
        to = memberAddress(b)
        if (!to) { await log('member', { kind: 'skipped', reason: 'no member email' }); results.push({ ...job, skipped: 'booking has no customer email' }); continue }
      }

      const { subject, html } = renderBookingEmail(job.kind, ctxFor(job.recipient))
      try {
        if (!dry) await sendEmail({ to, subject, html })
      } catch (e) {
        const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200)
        console.error('notify/event send failed', bookingId, job.kind, reason)
        await log(job.recipient, { kind: 'send_failed', reason, to })
        results.push({ ...job, to: maskEmail(to), failed: reason }); continue
      }
      await log(job.recipient, { kind: job.kind, to })
      stamps[`${event}_${slot(job.recipient)}`] = FieldValue.serverTimestamp()
      results.push({ ...job, to: maskEmail(to), sent: true })
    }

    // The stamp is what the backstop reads — written after the log so a
    // crash between the two leaves the slot retryable, never silent.
    // Nested map + merge: touches only `notified.<slot>`, and does not throw
    // if the app deleted the booking between our read and this write.
    if (!dry && Object.keys(stamps).length) await bookingRef.set({ notified: stamps }, { merge: true }).catch(e => console.error('notify stamp failed', bookingId, e))

    const allSkipped = results.every(r => r.skipped === 'already sent')
    return NextResponse.json({ ok: true, dry, bookingId, event, ...(allSkipped ? { skipped: 'already sent' } : {}), results, ...(whatsapp.length ? { whatsapp } : {}) })
  } catch (e) {
    console.error('notify/event failed:', e)
    const reason = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200)
    return NextResponse.json({ ok: false, error: 'notify failed', reason }, { status: 500 })
  }
}
