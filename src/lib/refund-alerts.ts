// Server only. Tells the admins when a guest's refund has not gone back:
// the processor did not send it (`manual_review`), or it has sat "in
// progress" for hours. One mail lists every open case; it goes out when a
// case is new and again once a day until someone closes it out on
// Admin → Money. Reads bookings, writes only `email_log` — never a booking.
//
// Called from the scheduled poll (/api/notify/bookings) and from
// /api/notify/event shortly after a decline or cancellation, and at once on
// the `refund_failed` event.
import { ADMIN_EMAILS } from './admin'
import { sendEmail } from './email'
import { SITE, button, esc, fmtXof, row, shell, subj, type Rendered } from './email-templates'
import { logIsTerminal } from './notify'
import { paymentMethodLabel } from './payments'
import { refundDue, refundFailureText, type RefundDue } from './refunds'
import type { Booking } from './schema'

type Doc = FirebaseFirestore.DocumentData
export interface DueCase { id: string; b: Doc; due: RefundDue; fresh: boolean }

/** Remind again after this long while a case is still open. Under 24h so a
 *  once-a-day schedule never skips a day on a few minutes of drift. */
const REMIND_AFTER_MS = 20 * 3600 * 1000
const logId = (bookingId: string) => `${bookingId}_refund_alert_admin`

const waited = (since: number | null, now: number) => {
  if (!since) return '—'
  const h = Math.max(0, Math.round((now - since) / 3600_000))
  return h < 1 ? 'under an hour' : h < 48 ? `${h} hour${h === 1 ? '' : 's'}` : `${Math.round(h / 24)} days`
}
const dayOf = (v: unknown) => {
  const t = v as { toDate?: () => Date } | undefined
  const d = v instanceof Date ? v : typeof t?.toDate === 'function' ? t.toDate() : null
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' }) : null
}

/** The admin mail: every open case, newest wait first. English — internal. */
export function renderRefundAlert(cases: DueCase[], now = Date.now()): Rendered {
  const total = cases.reduce((s, c) => s + c.due.total, 0)
  const fresh = cases.filter((c) => c.fresh).length
  const one = cases.length === 1
  const what = one ? `${fmtXof(total)} XOF owed to a guest` : `${cases.length} refunds, ${fmtXof(total)} XOF owed to guests`
  const subject = subj(fresh > 0 ? `Refund not sent: ${what}` : `Still not refunded: ${what}`)
  const blocks = cases.map(({ id, b, due, fresh: isNew }) => {
    const pay = (b.payment ?? {}) as Doc
    const ref = pay.providerTransactionId || pay.depositId || pay.paymentIntentId || pay.sessionId || null
    const why = due.manual > 0 ? refundFailureText(due.code) : 'The refund was started and has not arrived.'
    const ended = dayOf(b.cancelledAt)
    return `<table style="border-collapse:collapse;margin:0 0 18px">
      ${row('Booking', `${esc(b.title || '—')}${isNew ? '' : ' <span style="color:#8a8577;font-weight:400">(reminder)</span>'}`)}
      ${row('Partner', esc(b.provider || '—'))}
      ${row('Guest', esc(b.customerName || '—'))}
      ${row('To send back', `${fmtXof(due.total)} XOF`)}
      ${row('Paid with', esc(paymentMethodLabel(pay as Booking['payment'], 'en')))}
      ${row('What happened', esc(why))}
      ${row('Status', esc(`${b.status || '—'}${ended ? ` on ${ended}` : ''}`))}
      ${row('Waiting', esc(waited(due.since, now)))}
      ${ref ? row('Payment reference', esc(ref)) : ''}
      ${row('Booking reference', esc(id))}
    </table>`
  }).join('')
  const html = shell('Palmera admin', one ? 'A refund has not reached the guest' : `${cases.length} refunds have not reached the guests`, `
    <p style="color:#2a2119;font-size:14px">${one ? 'This booking was' : 'These bookings were'} cancelled or declined after the guest paid, and the money has not gone back. Nothing will retry it: someone has to send it.</p>
    ${blocks}
    <p style="color:#2a2119;font-size:14px"><strong>1.</strong> Refund the payment in the processor's dashboard (pawaPay for mobile money, Stripe for cards), or send it to the guest directly.<br><strong>2.</strong> Open Money, find the booking under “Cancellations &amp; refunds” and mark it refunded.</p>
    ${button(`${SITE}/admin/money#refunds`, 'Open Money')}
    <p style="color:#8a8577;font-size:11px">You will get this again each day until every refund here is marked as sent.</p>`)
  return { subject, html }
}

/** Every booking with a refund that has not reached the guest. Three
 *  single-field equality queries (no composite index), merged by id. */
export async function findRefundsDue(db: FirebaseFirestore.Firestore, now = Date.now()): Promise<{ id: string; b: Doc; due: RefundDue }[]> {
  const col = db.collection('bookings')
  const snaps = await Promise.all([
    col.where('refundNeedsReview', '==', true).get(),
    col.where('payment.refundState', '==', 'manual_review').get(),
    col.where('payment.refundState', '==', 'processing').get(),
  ])
  const seen = new Map<string, Doc>()
  for (const s of snaps) for (const d of s.docs) seen.set(d.id, d.data())
  const out: { id: string; b: Doc; due: RefundDue }[] = []
  for (const [id, b] of seen) {
    const due = refundDue(b as Parameters<typeof refundDue>[0], now)
    if (due) out.push({ id, b, due })
  }
  return out.sort((x, y) => (x.due.since ?? now) - (y.due.since ?? now))
}

export interface RefundAlertResult { due: number; totalXof: number; sent: boolean; fresh: string[]; skipped?: string; failed?: string }

/** Find the open cases and mail the admins if any is new or due a reminder. */
export async function alertRefundsDue(db: FirebaseFirestore.Firestore, opts: { dry?: boolean; now?: number } = {}): Promise<RefundAlertResult> {
  const now = opts.now ?? Date.now()
  const open = await findRefundsDue(db, now)
  const totalXof = open.reduce((s, c) => s + c.due.total, 0)
  if (open.length === 0) return { due: 0, totalXof: 0, sent: false, fresh: [], skipped: 'nothing owed' }

  const logs = await db.getAll(...open.map((c) => db.collection('email_log').doc(logId(c.id))))
  const prior = new Map(logs.filter((s) => s.exists).map((s) => [s.id, s.data() as Doc]))
  const cases: DueCase[] = open.map((c) => ({ ...c, fresh: !logIsTerminal(prior.get(logId(c.id))) }))
  const lastSent = (c: DueCase) => prior.get(logId(c.id))?.sentAt?.toMillis?.() ?? 0
  const fresh = cases.filter((c) => c.fresh).map((c) => c.id)
  const remind = cases.some((c) => !c.fresh && now - lastSent(c) > REMIND_AFTER_MS)
  if (fresh.length === 0 && !remind) return { due: open.length, totalXof, sent: false, fresh, skipped: 'admins already told today' }
  if (opts.dry) return { due: open.length, totalXof, sent: false, fresh, skipped: 'dry run' }

  const mail = renderRefundAlert(cases, now)
  let failed: string | undefined
  for (const to of ADMIN_EMAILS) {
    try { await sendEmail({ to, ...mail }) } catch (e) {
      failed = (e instanceof Error ? e.message : String(e)).slice(0, 200)
      console.error('refund alert failed', failed)
    }
  }
  // One row per booking so the Emails page shows which cases were raised. A
  // failed send stays retryable (`send_failed` is not terminal).
  const batch = db.batch()
  for (const c of cases) {
    const before = prior.get(logId(c.id))
    batch.set(db.collection('email_log').doc(logId(c.id)), {
      kind: failed ? 'send_failed' : 'admin_refund_alert', event: 'refund_alert',
      ...(failed ? { reason: failed } : {}),
      to: ADMIN_EMAILS[0] ?? '', bookingId: c.id, title: c.b.title ?? null, amountXof: c.due.total,
      sentAt: new Date(now),
      firstSentAt: before?.firstSentAt ?? (failed ? null : new Date(now)),
      alerts: (Number(before?.alerts) || 0) + (failed ? 0 : 1),
    })
  }
  await batch.commit()
  return { due: open.length, totalXof, sent: !failed, fresh, ...(failed ? { failed } : {}) }
}
