// Server only. Tells the admins when a guest's refund has not gone back:
// the processor did not send it (`manual_review`), or it has sat "in
// progress" for hours. Guests are promised their money within 48 hours, so
// the mail counts down to that: it goes out when a case is new, again when
// 24 and 12 hours are left, and every day once the promise is broken, until
// someone closes the case out on Admin → Money. One mail lists every open
// case. Reads bookings, writes only `email_log` — never a booking.
//
// Called from the scheduled poll (/api/notify/bookings) and from
// /api/notify/event shortly after a decline or cancellation, and at once on
// the `refund_failed` event.
import { ADMIN_EMAILS } from './admin'
import { sendEmail } from './email'
import { SITE, button, esc, fmtXof, row, shell, subj, type Rendered } from './email-templates'
import { logIsTerminal } from './notify'
import { paymentMethodLabel } from './payments'
import { durationText, refundDeadline, refundDue, refundFailureText, waitsForPawapay, type RefundDue } from './refunds'
import type { Booking } from './schema'

type Doc = FirebaseFirestore.DocumentData
export interface DueCase { id: string; b: Doc; due: RefundDue; fresh: boolean }

/** Once a refund is overdue, say so again after this long. Under 24h so a
 *  once-a-day schedule never skips a day on a few minutes of drift. */
const REMIND_AFTER_MS = 20 * 3600 * 1000
const logId = (bookingId: string) => `${bookingId}_refund_alert_admin`

/** Who is told: every admin, plus any address in REFUND_ALERT_EMAILS
 *  (comma-separated, set in the host's environment) — a promise with a
 *  deadline should not hang on one inbox. */
export const refundAlertRecipients = (): string[] => [...new Set([
  ...ADMIN_EMAILS,
  ...String(process.env.REFUND_ALERT_EMAILS || '').split(',').map((e) => e.trim()).filter((e) => e.includes('@')),
])]

const dayOf = (v: unknown) => {
  const t = v as { toDate?: () => Date } | undefined
  const d = v instanceof Date ? v : typeof t?.toDate === 'function' ? t.toDate() : typeof v === 'number' ? new Date(v) : null
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' }) : null
}
const momentOf = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' })

/** The admin mail: every open case, the longest wait first. English — internal. */
export function renderRefundAlert(cases: DueCase[], now = Date.now()): Rendered {
  const total = cases.reduce((s, c) => s + c.due.total, 0)
  const one = cases.length === 1
  const what = one ? `${fmtXof(total)} XOF owed to a guest` : `${cases.length} refunds, ${fmtXof(total)} XOF owed to guests`
  // The subject carries the most urgent deadline in the list.
  const deadlines = cases.map((c) => refundDeadline(c.due, now))
  const overdue = deadlines.filter((d) => d.overdue).length
  const tightest = deadlines.filter((d) => d.leftMs !== null).sort((a, z) => a.leftMs! - z.leftMs!)[0]
  const subject = subj(
    overdue > 0 ? `OVERDUE refund${overdue > 1 ? 's' : ''}, promised within 48 hours: ${what}`
    : tightest ? `${durationText(tightest.leftMs!)} left to refund: ${what}`
    : `Refund to send within 48 hours: ${what}`)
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
      ${row('Guest waiting', esc(due.since ? durationText(now - due.since) : '—'))}
      ${row('Promised by', (() => { const d = refundDeadline(due, now); return due.dueBy === null ? 'within 48 hours' : `${esc(momentOf(due.dueBy))} <span style="color:${d.overdue ? '#b25f5f' : '#8a8577'}">(${esc(d.overdue ? d.text.toUpperCase() : d.text)})</span>` })())}
      ${ref ? row('Payment reference', esc(ref)) : ''}
      ${row('Booking reference', esc(id))}
    </table>`
  }).join('')
  const title = overdue > 0
    ? (one ? 'A refund is overdue' : `${overdue} of ${cases.length} refunds are overdue`)
    : one ? 'A refund has not reached the guest' : `${cases.length} refunds have not reached the guests`
  const html = shell('Palmera admin', title, `
    <p style="color:#2a2119;font-size:14px">${one ? 'This booking was' : 'These bookings were'} cancelled or declined after the guest paid, and the money has not gone back. We promise guests their refund within 48 hours. Someone has to send it.</p>
    ${blocks}
    <p style="color:#2a2119;font-size:14px"><strong>1.</strong> Refund the payment in the processor's dashboard (pawaPay for mobile money, Stripe for cards), or send it to the guest directly.<br><strong>2.</strong> Open Money, find the booking under “Cancellations &amp; refunds” and mark it refunded. A pawaPay refund closes there on its own once pawaPay confirms it.</p>
    ${button(`${SITE}/admin/money#refunds`, 'Open Money')}
    <p style="color:#8a8577;font-size:11px">You will get this again when 24 and 12 hours are left, and every day once a refund is overdue, until each one here is refunded. Times are Dakar time.</p>`)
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
    if (waitsForPawapay(b as Parameters<typeof waitsForPawapay>[0])) continue
    const due = refundDue(b as Parameters<typeof refundDue>[0], now)
    if (due) out.push({ id, b, due })
  }
  return out.sort((x, y) => (x.due.since ?? now) - (y.due.since ?? now))
}

/** A case the admins already know about: is it time to say it again? Yes
 *  when it has moved a step closer to the deadline since the last mail, and
 *  daily while it is overdue. */
export function dueAReminder(due: RefundDue, told: Doc | undefined, now: number): boolean {
  if (!told) return true
  const d = refundDeadline(due, now)
  const last = told.sentAt?.toMillis?.() ?? (told.sentAt instanceof Date ? told.sentAt.getTime() : 0)
  return d.stage > (Number(told.stage) || 0) || (d.overdue && now - last > REMIND_AFTER_MS)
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
  const fresh = cases.filter((c) => c.fresh).map((c) => c.id)
  // Say it again when a case moves a step closer to the deadline (24h left,
  // 12h left, overdue), and daily for as long as it stays overdue.
  const escalated = cases.some((c) => !c.fresh && dueAReminder(c.due, prior.get(logId(c.id)), now))
  if (fresh.length === 0 && !escalated) return { due: open.length, totalXof, sent: false, fresh, skipped: 'admins already told at this stage' }
  if (opts.dry) return { due: open.length, totalXof, sent: false, fresh, skipped: 'dry run' }

  const mail = renderRefundAlert(cases, now)
  let failed: string | undefined
  const recipients = refundAlertRecipients()
  for (const to of recipients) {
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
      to: recipients[0] ?? '', recipients: recipients.length, bookingId: c.id, title: c.b.title ?? null, amountXof: c.due.total,
      // The stage we have told them about; a failed send keeps the old one so it is retried.
      stage: failed ? (Number(before?.stage) || 0) : refundDeadline(c.due, now).stage,
      dueBy: c.due.dueBy === null ? null : new Date(c.due.dueBy),
      sentAt: new Date(now),
      firstSentAt: before?.firstSentAt ?? (failed ? null : new Date(now)),
      alerts: (Number(before?.alerts) || 0) + (failed ? 0 : 1),
    })
  }
  await batch.commit()
  return { due: open.length, totalXof, sent: !failed, fresh, ...(failed ? { failed } : {}) }
}
