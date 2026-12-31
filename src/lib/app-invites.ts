// Server only. Three emails that take a website guest to the app (Jordan,
// Dec 29 #108): right after booking, the evening before, two days after.
//   app_invites/{bookingId}         which of the three went out; no client access
//   app_invite_stops/{emailHash}    people who unsubscribed; no client access
//   admin_settings/app_invites      { on, since, dailyLimit }
// Off until an admin turns it on, and then only for bookings made after that.
// Never at the cost of a ticket or booking email: they run last, and stop when
// the day's emails reach the limit.
import { createHash, randomBytes } from 'crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from './firebase-admin'
import { appInvite, SITE, type InviteEvent, type InviteStep } from './email-templates'

type Doc = FirebaseFirestore.DocumentData
const HOUR = 3600e3, DAY = 24 * HOUR
const STEPS: InviteStep[] = [1, 2, 3]
const MAX_PER_RUN = 25
const MAX_TRIES = 3
const LIMITS = [70, 0]          // emails in 24 hours, all kinds; 0 = no limit
const INVITES = () => adminDb().collection('app_invites')
const STOPS = () => adminDb().collection('app_invite_stops')
const SETTINGS = () => adminDb().collection('admin_settings').doc('app_invites')
const ms = (v: unknown): number | null => (v instanceof Date ? v.getTime() : (v as { toMillis?: () => number } | null)?.toMillis?.() ?? null)
const hashOf = (email: string) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex')

// ── the switch ──────────────────────────────────────────────────────────────
export interface InviteSettings { on: boolean; since: string | null; dailyLimit: number }
export async function inviteSettings(): Promise<InviteSettings> {
  const d = (await SETTINGS().get()).data()
  const since = ms(d?.since)
  return { on: d?.on === true && since !== null, since: since === null ? null : new Date(since).toISOString(), dailyLimit: LIMITS.includes(d?.dailyLimit) ? d!.dailyLimit : LIMITS[0] }
}
export async function saveInviteSettings(b: { on?: unknown; dailyLimit?: unknown }, by: string): Promise<InviteSettings> {
  const cur = await inviteSettings(), now = new Date()
  const on = typeof b.on === 'boolean' ? b.on : cur.on
  const dailyLimit = LIMITS.includes(b.dailyLimit as number) ? b.dailyLimit as number : cur.dailyLimit
  // Turning it on starts from now, every time: no backlog.
  await SETTINGS().set({ on, dailyLimit, updatedAt: now, updatedBy: by, ...(on && !cur.on ? { since: now } : {}) }, { merge: true })
  if (on !== cur.on) await adminDb().collection('admin_actions').add({ kind: on ? 'app_invites_on' : 'app_invites_off', by, at: now })
  return inviteSettings()
}

// ── when (pure; Dakar is on UTC all year) ───────────────────────────────────
const at = (day: number, hours: number) => Math.floor(day / DAY) * DAY + hours * HOUR
/** From when until when a step may be sent, or null when it never is. */
export function windowOf(step: InviteStep, created: number, start: number): { from: number; until: number } | null {
  if (step === 1) return { from: created, until: Math.min(created + DAY, start) }
  if (step === 2) {
    // "It's tomorrow" is only true until midnight. Someone who booked after
    // 18:00 has just had the first one.
    const from = at(start - DAY, 18)
    return start - created < DAY || created > from ? null : { from, until: at(start, 0) }
  }
  const from = at(start + 2 * DAY, 11)
  return { from, until: from + 2 * DAY }
}
export function dueStep(created: number, start: number, now: number, done: (s: InviteStep) => boolean): InviteStep | null {
  for (const s of STEPS) {
    const w = windowOf(s, created, start)
    if (w && now >= w.from && now < w.until && !done(s)) return s
  }
  return null
}
/** A paid website booking for an event, by someone the app does not know. */
const eligible = (b: Doc | undefined, since: number): b is Doc =>
  !!b && b.source === 'web' && !b.billId && !b.customerId && !!b.experienceId && b.paymentStatus === 'paid' && ['confirmed', 'completed'].includes(b.status)
  && (ms(b.createdAt) ?? 0) >= since && ms(b.scheduledFor) !== null && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.customerEmail || ''))

/** Whether this email or phone already has a Palmera app profile. Throws when
 *  that cannot be told, so nobody is written to by mistake. */
async function hasApp(email: string, phone: string): Promise<boolean> {
  const { getAuth } = await import('firebase-admin/auth')
  const find = (p: Promise<{ uid: string }>) => p.then((u) => u.uid, (e: { code?: string }) => {
    if (e?.code === 'auth/user-not-found' || e?.code === 'auth/invalid-phone-number' || e?.code === 'auth/invalid-email') return null
    throw e
  })
  const uids = await Promise.all([find(getAuth().getUserByEmail(email)), phone ? find(getAuth().getUserByPhoneNumber(phone)) : null])
  // A business login without a profile is not the app.
  for (const uid of uids) if (uid && (await adminDb().collection('profiles').doc(uid).get()).exists) return true
  return false
}

async function comingUp(notId: string, now: number): Promise<InviteEvent[]> {
  const { readWebEvents } = await import('./web-events')
  return (await readWebEvents()).filter((e) => e.id !== notId && Date.parse(e.start) > now && e.options.length > 0).slice(0, 3)
    .map((e) => ({ title: e.title, place: e.business || e.place, start: new Date(e.start), photo: e.photo || e.image, url: `${SITE}/events/${encodeURIComponent(e.id)}` }))
}

type Outcome = 'sent' | 'none' | 'has app' | 'unsubscribed' | 'failed' | 'quota'
/** The one email this booking is due, if any. Claimed before it is sent, so
 *  two runs at once can never send it twice. */
export async function inviteFor(bookingId: string, since: number, o: { now?: number; dry?: boolean } = {}): Promise<Outcome> {
  const db = adminDb(), now = o.now ?? Date.now(), ref = INVITES().doc(bookingId)
  const [bs, is] = await Promise.all([db.collection('bookings').doc(bookingId).get(), ref.get()])
  const b = bs.data(), had = is.data()
  if (!eligible(b, since)) return 'none'
  const x = (await db.collection('experiences').doc(b.experienceId).get()).data()
  if (!x) return 'none'
  const start = ms(x.eventDate) ?? ms(b.scheduledFor)!
  const done = (d: Doc | undefined) => (s: InviteStep) => { const t = d?.steps?.[s]; return !!t && (t.state !== 'failed' || t.tries >= MAX_TRIES) }
  const step = dueStep(ms(b.createdAt)!, start, now, done(had))
  if (!step) return 'none'
  const email = String(b.customerEmail).trim()
  if ((await STOPS().doc(hashOf(email)).get()).exists) return 'unsubscribed'
  if (await hasApp(email, String(b.customerPhone || ''))) return 'has app'
  if (o.dry) return 'sent'

  const token = await db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data()
    if (done(d)(step)) return null
    const key: string = d?.token ?? randomBytes(24).toString('hex')
    const claim = { state: 'sending', at: new Date(now), tries: (d?.steps?.[step]?.tries ?? 0) + 1 }
    if (d) tx.update(ref, { [`steps.${step}`]: claim })
    else tx.set(ref, { token: key, emailHash: hashOf(email), createdAt: new Date(now), steps: { [step]: claim } })
    return key
  })
  if (!token) return 'none'
  const log = db.collection('email_log').doc(`${bookingId}_app_invite_${step}`)
  const row = { event: `app_invite_${step}`, to: email, party: 'member', bookingId, title: b.title ?? null, sentAt: new Date() }
  try {
    const stop = `${SITE}/email/stop/${token}`
    const mail = appInvite(step, {
      firstName: String(b.customerName || '').trim().split(/\s+/)[0] || '', event: String(x.title || b.title || ''), start: new Date(start),
      venue: String(x.locationName || x.location || b.provider || ''), upcoming: step === 3 ? await comingUp(b.experienceId, now) : [], stopUrl: stop,
    })
    const { sendEmail } = await import('@/lib/email')
    await sendEmail({ to: email, subject: mail.subject, html: mail.html, headers: { 'List-Unsubscribe': `<${SITE}/api/email/stop?t=${token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } })
  } catch (e) {
    const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200), quota = /quota|rate_limit/i.test(reason)
    await ref.update({ [`steps.${step}.state`]: 'failed', ...(quota ? { [`steps.${step}.tries`]: FieldValue.increment(-1) } : {}) })
    await log.set({ ...row, kind: 'send_failed', reason })
    return quota ? 'quota' : 'failed'
  }
  await ref.update({ [`steps.${step}.state`]: 'sent' })
  await log.set({ ...row, kind: `app_invite_${step}` })
  return 'sent'
}

/** Every email of the last 24 hours, tickets included. */
async function sentToday(now: number): Promise<number> {
  const db = adminDb(), from = new Date(now - DAY)
  const [log, receipts] = await Promise.all([db.collection('email_log').where('sentAt', '>=', from).get(), db.collection('web_payments').where('receiptSentAt', '>=', from).get()])
  const NOT_SENT = ['send_failed', 'skipped', 'opted_out', 'duplicate_suppressed']
  return receipts.size + log.docs.filter((d) => d.data().channel !== 'whatsapp' && !NOT_SENT.includes(d.data().kind)).length
}
const roomLeft = async (s: InviteSettings, now: number) => (s.dailyLimit ? Math.max(0, s.dailyLimit - await sentToday(now)) : Infinity)

/** Right after the ticket email. The poll below catches what this misses. */
export async function inviteAfterBooking(paymentId: string): Promise<void> {
  const s = await inviteSettings()
  if (!s.on) return
  const id = (await adminDb().collection('web_payments').doc(paymentId).get()).data()?.bookingId
  if (id && await roomLeft(s, Date.now()) > 0) await inviteFor(String(id), Date.parse(s.since!))
}

/** The last pass of the notify poll. Counts only: its output is public. */
export async function sweepInvites(o: { now?: number; dry?: boolean } = {}): Promise<{ on: boolean; sent: number; hasApp: number; unsubscribed: number; failed: number; held: boolean }> {
  const s = await inviteSettings(), now = o.now ?? Date.now()
  const out = { on: s.on, sent: 0, hasApp: 0, unsubscribed: 0, failed: 0, held: false }
  if (!s.on) return out
  const since = Date.parse(s.since!)
  const web = await adminDb().collection('bookings').where('source', '==', 'web').get()
  // Past the last window there is nothing left to send; a moved event is read again in inviteFor.
  const open = web.docs.filter((d) => { const b = d.data(); return eligible(b, since) && now < ms(b.scheduledFor)! + 30 * DAY })
  if (!open.length) return out
  let room = Math.min(MAX_PER_RUN, await roomLeft(s, now))
  for (const d of open) {
    if (room <= 0) { out.held = true; break }
    try {
      const r = await inviteFor(d.id, since, { now, dry: o.dry })
      if (r === 'sent') { out.sent++; room-- } else if (r === 'has app') out.hasApp++; else if (r === 'unsubscribed') out.unsubscribed++; else if (r === 'failed') out.failed++
      else if (r === 'quota') { out.held = true; break }
    } catch (e) { out.failed++; console.error('app invite failed', d.id, e) }
  }
  return out
}

// ── unsubscribe ─────────────────────────────────────────────────────────────
/** `false` when the link is not one of ours. */
export async function stopInvites(token: unknown): Promise<boolean> {
  const t = String(token ?? '')
  if (!/^[a-f0-9]{48}$/.test(t)) return false
  const s = await INVITES().where('token', '==', t).limit(1).get()
  if (!s.empty) { await STOPS().doc(String(s.docs[0].data().emailHash)).set({ at: new Date() }); return true }
  // An invite a business sent to its own client (client-lists.ts): one stop
  // covers both kinds.
  const c = await adminDb().collection('client_invites').where('token', '==', t).limit(1).get()
  const emailHash = c.empty ? '' : String(c.docs[0].data().emailHash || '')
  if (!emailHash) return false
  await STOPS().doc(emailHash).set({ at: new Date() })
  return true
}
