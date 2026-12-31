// WhatsApp booking alerts to partners, through Twilio. Server-only (reads
// credentials from the environment) — import from API routes, never from a
// 'use client' file.
//
// It rides beside the booking emails: the same events, the same log
// (`email_log`, rows marked `channel: 'whatsapp'`), its own on/off switch
// (`providers.notificationPrefs.whatsapp`, on unless switched off).
//
// A partner must never be messaged twice or needlessly, so every send:
//   · claims its slot in a transaction before calling Twilio (an event retry
//     or the scheduled check arriving at the same moment sends nothing);
//   · is refused when the same guest, listing and time was already announced
//     in the last few minutes (the app has written duplicate bookings);
//   · is never retried once claimed, even if we lose the answer;
//   · and a cancellation is only announced for a booking the partner was
//     told about.
// Reminders are held back at night (Dakar time) and go out once.
//
// Environment: TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET,
// TWILIO_WHATSAPP_FROM. Until all four are set nothing is sent and nothing
// is written. TWILIO_AUTH_TOKEN is only for answering a partner's reply
// (the last section here): Twilio signs what it posts to us with it. Templates are found by name in the Twilio account, so adding
// or re-submitting one needs no change here; TWILIO_WHATSAPP_TEMPLATES
// (JSON, `{ "<name>": { "fr": "HX…", "en": "HX…" } }`) overrides the lookup.
import { guestKey } from '@/lib/guest-key'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { SITE, fmtXof, type MailLang } from './email-templates'
import { alertWhatsApp, sendableWhatsApp } from './contact'
import { sourceLine } from './booking-source'
import { alertsOf, numberRows, type AlertKey, type NumberRow } from './business-numbers'
import { isUnpaidCheckoutStub, partnerLang } from './notify'

type Doc = FirebaseFirestore.DocumentData
type Db = FirebaseFirestore.Firestore

/** The four messages a partner can get. */
export type WaKind = 'request' | 'reminder' | 'confirmed' | 'cancelled'

/** Template names in the Twilio account. `noTotal` is the wording without
 *  the amount, for a free reservation; until it exists the first template
 *  is used and the amount reads "no online payment". */
export const WA_TEMPLATES: Record<WaKind, { name: string; noTotal?: string; reply?: string; replyNoTotal?: string }> = {
  // `reply` / `replyNoTotal`: the same wording with Confirm and Decline
  // buttons (see "When a partner answers"). Used as soon as WhatsApp has
  // approved them; until then the plain ones go out.
  request: { name: 'palmera_booking_request', noTotal: 'palmera_reservation_request', reply: 'palmera_booking_request_reply', replyNoTotal: 'palmera_reservation_request_reply' },
  reminder: { name: 'palmera_booking_reminder', reply: 'palmera_booking_reminder_reply' },
  confirmed: { name: 'palmera_booking_confirmed', noTotal: 'palmera_reservation_confirmed' },
  cancelled: { name: 'palmera_booking_cancelled' },
}
/** A payout on its way, to the numbers that ask for it (item 106). Nothing is
 *  sent until WhatsApp has approved it. Values: 1 business, 2 amount,
 *  3 period, 4 reference. */
export const PAYOUT_TEMPLATE = 'palmera_payout_sent'
const TEMPLATE_NAMES = [PAYOUT_TEMPLATE, ...Object.values(WA_TEMPLATES).flatMap((t) => [t.name, t.noTotal, t.reply, t.replyNoTotal].filter((n): n is string => !!n))]

// ── Configuration ───────────────────────────────────────────────────────────
export function whatsappConfig() {
  const accountSid = (process.env.TWILIO_ACCOUNT_SID || '').trim()
  const keySid = (process.env.TWILIO_API_KEY_SID || '').trim()
  const keySecret = (process.env.TWILIO_API_KEY_SECRET || '').trim()
  const raw = (process.env.TWILIO_WHATSAPP_FROM || '').trim()
  const from = !raw ? '' : raw.startsWith('whatsapp:') ? raw : `whatsapp:${raw}`
  return { accountSid, keySid, keySecret, from, ready: !!(accountSid && keySid && keySecret && from) }
}
const basicAuth = (c: { keySid: string; keySecret: string }) => `Basic ${Buffer.from(`${c.keySid}:${c.keySecret}`).toString('base64')}`

// ── Templates ───────────────────────────────────────────────────────────────
/** `status` is WhatsApp's review status, lower-case; '' when it is not known
 *  (a template named in TWILIO_WHATSAPP_TEMPLATES). */
export interface WaTemplate { name: string; lang: MailLang; sid: string; status: string }

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
const langOf = (v: unknown): MailLang | null => {
  const s = String(v ?? '').toLowerCase()
  return s.startsWith('fr') ? 'fr' : s.startsWith('en') ? 'en' : null
}
/** Which of our templates an item in the account is, if any. */
function templateName(candidates: unknown[]): string | null {
  for (const c of candidates) {
    const n = norm(c)
    if (!n) continue
    // Longest first: no name here is a prefix of another, but stay safe.
    const hit = [...TEMPLATE_NAMES].sort((a, z) => z.length - a.length).find((t) => n === t || n.startsWith(`${t}_`))
    if (hit) return hit
  }
  return null
}

/** One item of Twilio's Content API, read defensively: the approval block
 *  has been documented under more than one key. */
export function parseTemplate(item: Doc): WaTemplate | null {
  const block = item?.approval_requests ?? item?.approvals ?? {}
  const first = Array.isArray(block) ? block[0] : block
  const approval = (first?.whatsapp ?? first ?? {}) as Doc
  const name = templateName([approval.name, item?.friendly_name])
  const sid = String(item?.sid || '')
  if (!name || !/^HX[0-9a-f]{32}$/i.test(sid)) return null
  const tail = norm(item?.friendly_name).split('_').pop()
  const lang = langOf(item?.language) ?? langOf(tail)
  if (!lang) return null
  return { name, lang, sid, status: String(approval.status || '').toLowerCase() }
}

const reviewRank = (status: string) => (status === 'approved' ? 2 : ['rejected', 'paused', 'disabled'].includes(status) ? 0 : 1)
const TEMPLATE_TTL_MS = 5 * 60 * 1000
let cached: { at: number; list: WaTemplate[] } | null = null

/** Our templates as they stand in the Twilio account (5-minute cache). */
export async function whatsappTemplates(opts: { fresh?: boolean } = {}): Promise<WaTemplate[]> {
  const override = (process.env.TWILIO_WHATSAPP_TEMPLATES || '').trim()
  if (override) {
    const map = JSON.parse(override) as Record<string, Partial<Record<MailLang, string>>>
    return Object.entries(map).flatMap(([name, byLang]) =>
      (['fr', 'en'] as MailLang[]).filter((l) => byLang?.[l]).map((l) => ({ name: norm(name), lang: l, sid: String(byLang[l]), status: '' })))
  }
  if (!opts.fresh && cached && Date.now() - cached.at < TEMPLATE_TTL_MS) return cached.list
  const cfg = whatsappConfig()
  if (!cfg.ready) return []
  const found = new Map<string, WaTemplate>()
  let url: string | null = 'https://content.twilio.com/v1/ContentAndApprovals?PageSize=100'
  for (let page = 0; url && page < 10; page++) {
    const res: Response = await fetch(url, { headers: { authorization: basicAuth(cfg) }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`twilio templates: HTTP ${res.status}`)
    const body = await res.json() as Doc
    for (const item of (body.contents ?? body.content ?? []) as Doc[]) {
      const t = parseTemplate(item)
      if (!t) continue
      const key = `${t.name}:${t.lang}`
      // A rejected template and its reworded replacement share a name:
      // approved beats in review, and both beat rejected.
      if (!found.has(key) || reviewRank(t.status) > reviewRank(found.get(key)!.status)) found.set(key, t)
    }
    const next = body.meta?.next_page_url
    url = typeof next === 'string' && next.startsWith('https://content.twilio.com/') ? next : null
  }
  cached = { at: Date.now(), list: [...found.values()] }
  return cached.list
}

/** Approved, or review status unknown (then Twilio is the judge). */
export const templateSendable = (t: WaTemplate | undefined) => !!t && (t.status === '' || t.status === 'approved')

/** The template for a message, and whether the amount is one of its values. */
export function pickTemplate(list: WaTemplate[], kind: WaKind, lang: MailLang, hasTotal: boolean, opts: { buttons?: boolean } = {}): { template?: WaTemplate; withTotal: boolean; buttons?: boolean; reason?: string } {
  const spec = WA_TEMPLATES[kind]
  const find = (name: string | undefined) => (name ? list.find((t) => t.name === name && t.lang === lang) : undefined)
  const takesTotal = kind === 'request' || kind === 'confirmed'
  // Buttons first: answering from the message matters more than the exact
  // wording of the amount.
  if (opts.buttons !== false) {
    if (takesTotal && !hasTotal && templateSendable(find(spec.replyNoTotal))) return { template: find(spec.replyNoTotal), withTotal: false, buttons: true }
    if (templateSendable(find(spec.reply))) return { template: find(spec.reply), withTotal: takesTotal, buttons: true }
  }
  if (takesTotal && !hasTotal && templateSendable(find(spec.noTotal))) return { template: find(spec.noTotal), withTotal: false }
  const main = find(spec.name)
  if (templateSendable(main)) return { template: main, withTotal: takesTotal }
  return { withTotal: takesTotal, reason: main ? `template ${spec.name} (${lang}) is ${main.status || 'not usable'} at WhatsApp` : `template ${spec.name} (${lang}) not found in the Twilio account` }
}

// ── What a message says ─────────────────────────────────────────────────────
/** WhatsApp refuses a value with a line break, a tab or a run of spaces, and
 *  an empty one. */
const value = (v: unknown, max: number, fallback: string) => {
  const s = String(v ?? '').replace(/[\r\n\t  ]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, max).trim()
  return s || fallback
}
const LOCALE: Record<MailLang, string> = { fr: 'fr-FR', en: 'en-GB' }
const TZ = 'Africa/Dakar'
/** "14 déc. 2026 à 20:00" / "14 Dec 2026 at 20:00", Dakar time. */
export function whenWhatsApp(b: Doc, lang: MailLang): string {
  const d: Date | undefined = b.scheduledFor instanceof Date ? b.scheduledFor : b.scheduledFor?.toDate?.()
  if (!d) return lang === 'fr' ? 'date à confirmer' : 'date to be confirmed'
  const day = d.toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ })
  const time = d.toLocaleTimeString(LOCALE[lang], { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ })
  return `${day} ${lang === 'fr' ? 'à' : 'at'} ${time}`
}
export const bookingHasTotal = (b: Doc) => typeof b.bookingTotal === 'number' && b.bookingTotal > 0

/** The listing with where it was booked (item 107), inside the value the
 *  approved templates already have. Only the listing's name is ever cut. */
const withSource = (title: string, b: Doc, lang: MailLang) => `${title} · ${sourceLine(b, lang === 'fr')}`

/** The numbered values a template is filled with. */
export function whatsappVariables(kind: WaKind, b: Doc, lang: MailLang, withTotal: boolean, actionRef?: string): Record<string, string> {
  const fr = lang === 'fr'
  const v: Record<string, string> = {
    1: value(b.customerName, 60, fr ? 'Un client' : 'A guest'),
    2: withSource(value(b.title, 80, 'Palmera'), b, lang),
    3: value(whenWhatsApp(b, lang), 60, '—'),
  }
  if (kind === 'request' || kind === 'confirmed') {
    v[4] = String(Math.max(1, Math.round(Number(b.guestCount) || 1)))
    if (withTotal) v[5] = bookingHasTotal(b) ? value(`${fmtXof(b.bookingTotal)} F CFA`, 40, '—') : (fr ? 'aucun paiement en ligne' : 'no online payment')
  }
  // The buttons' hidden value: always the next number after the visible ones.
  if (actionRef) v[Object.keys(v).length + 1] = actionRef
  return v
}

// ── Sending ─────────────────────────────────────────────────────────────────
/** A slot's token in its delivery-report address: only we can make one. */
export function statusToken(slot: string): string {
  const secret = process.env.NOTIFY_SECRET
  return secret ? createHmac('sha256', secret).update(`whatsapp-status:${slot}`).digest('hex').slice(0, 40) : ''
}
export function statusTokenMatches(slot: string, given: string | null): boolean {
  const want = Buffer.from(statusToken(slot))
  const got = Buffer.from(given || '')
  return want.length > 0 && want.length === got.length && timingSafeEqual(want, got)
}
const statusCallback = (slot: string) => {
  const k = statusToken(slot)
  return k ? `${SITE}/api/whatsapp/status?slot=${encodeURIComponent(slot)}&k=${k}` : undefined
}

export async function sendWhatsApp(opts: { to: string; contentSid: string; variables: Record<string, string>; slot?: string }): Promise<{ sid: string; status: string }> {
  const cfg = whatsappConfig()
  if (!cfg.ready) throw new Error('WhatsApp is not configured (TWILIO_* environment variables)')
  const form = new URLSearchParams({
    From: cfg.from,
    To: `whatsapp:${opts.to}`,
    ContentSid: opts.contentSid,
    ContentVariables: JSON.stringify(opts.variables),
  })
  const callback = opts.slot ? statusCallback(opts.slot) : undefined
  if (callback) form.set('StatusCallback', callback)
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${cfg.accountSid}/Messages.json`, {
    method: 'POST',
    headers: { authorization: basicAuth(cfg), 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(12_000),
  })
  const body = await res.json().catch(() => ({})) as Doc
  if (!res.ok || body.error_code) {
    throw new Error(`twilio ${res.status}: ${body.code ?? body.error_code ?? ''} ${body.message ?? body.error_message ?? ''}`.trim().slice(0, 200))
  }
  return { sid: String(body.sid || ''), status: String(body.status || 'queued') }
}

/** "+221 •••• 67" — enough to recognise a number in a log. */
export const maskPhone = (n: unknown) => {
  const s = String(n ?? '')
  return s.length < 8 ? (s ? '•••' : '') : `${s.slice(0, 4)} •••• ${s.slice(-2)}`
}

// ── One alert, end to end ───────────────────────────────────────────────────
export const partnerWhatsAppOff = (provider: Doc | undefined) => provider?.notificationPrefs?.whatsapp === false

export interface WaResult { kind: WaKind; sent?: boolean; skipped?: string; failed?: string; to?: string; template?: string }

const DUPLICATE_WINDOW_MS = 10 * 60 * 1000
const partyKey = (b: Doc) => `${guestKey(b)}__${b.experienceId}__${b.scheduledFor?.toMillis?.() ?? ''}`
/** A WhatsApp slot that must never be sent again. A claimed slot counts even
 *  if we never learned how the send ended: silence beats a second message. */
const slotSettled = (l: Doc | undefined) => !!l && l.kind !== 'send_failed' && l.kind !== 'skipped'

const alertKeyOf = (kind: WaKind): AlertKey => (kind === 'cancelled' ? 'cancellations' : 'bookings')
/** The business's own numbers. A failed read counts as none: alerts go out as before. */
async function numbersOf(db: Db, companyId: unknown): Promise<NumberRow[]> {
  if (!companyId) return []
  try { return numberRows((await db.collection('companies').doc(String(companyId)).collection('private').doc('staff_contacts').get()).data()?.list) }
  catch (e) { console.error('business numbers unread', e); return [] }
}

/** Decide, claim, send and log one alert. Never throws.
 *  `slot` is the `email_log` document id; the callers keep it stable per
 *  booking and occasion (`{bookingId}_created_partner_wa`, …). */
export async function alertPartnerWhatsApp(db: Db, a: {
  bookingId: string; b: Doc; kind: WaKind; slot: string
  provider: Doc | undefined; company: Doc | undefined
  /** Only send if the partner was told about this booking (cancellations). */
  onlyIfAnnounced?: boolean
  via?: string; dry?: boolean; now?: number
}): Promise<WaResult> {
  const { bookingId, b, kind, slot } = a
  const out = (r: Omit<WaResult, 'kind'>): WaResult => ({ kind, ...r })
  try {
    if (!whatsappConfig().ready) return out({ skipped: 'WhatsApp not configured' })
    const now = a.now ?? Date.now()
    const slotRef = db.collection('email_log').doc(slot)
    const base = { channel: 'whatsapp', bookingId, title: b.title ?? null, party: partyKey(b), sentAt: new Date(now), ...(a.via ? { via: a.via } : {}) }
    const note = async (data: Doc) => { if (!a.dry) await slotRef.set({ ...base, ...data }) }

    const existing = (await slotRef.get()).data()
    if (slotSettled(existing)) return out({ skipped: 'already sent' })
    if (partnerWhatsAppOff(a.provider)) { await note({ kind: 'opted_out' }); return out({ skipped: 'partner switched WhatsApp off' }) }
    const to = alertWhatsApp(a.provider, a.company)
    if (!to) { await note({ kind: 'skipped', reason: 'no WhatsApp number' }); return out({ skipped: 'no WhatsApp number' }) }
    // The business may have switched this kind off for this number (item 106).
    const mine = (await numbersOf(db, b.companyId)).find((r) => r.phone === to)
    const wants = mine?.alerts
    if (wants && !wants[alertKeyOf(kind)]) { await note({ kind: 'opted_out', reason: 'switched off for this number' }); return out({ skipped: 'switched off for this number' }) }
    if (a.onlyIfAnnounced && !(wants && !wants.bookings) && !b.notified?.created_partner) {
      const told = (await db.collection('email_log').doc(`${bookingId}_created_partner_wa`).get()).data()
      if (!told || !String(told.kind || '').startsWith('wa_')) return out({ skipped: 'partner was never told about this booking' })
    }
    const lang = partnerLang(a.provider)
    const ref = actionRef(bookingId)
    const picked = pickTemplate(await whatsappTemplates(), kind, lang, bookingHasTotal(b), { buttons: !!ref })
    if (!picked.template) { await note({ kind: 'skipped', reason: picked.reason }); return out({ skipped: picked.reason }) }
    const template = picked.template
    const variables = whatsappVariables(kind, b, lang, picked.withTotal, picked.buttons ? ref : undefined)
    if (a.dry) return out({ sent: false, skipped: 'dry run', to: maskPhone(to), template: `${template.name} (${lang})` })

    // Claim the slot, and the guest-listing-time it stands for, before sending.
    const lockRef = db.collection('email_log').doc(`walock_${createHash('sha1').update(`${kind}:${partyKey(b)}`).digest('hex').slice(0, 24)}`)
    const claim = await db.runTransaction(async (tx) => {
      const [s, lock] = await Promise.all([tx.get(slotRef), tx.get(lockRef)])
      if (slotSettled(s.data())) return 'already sent'
      const l = lock.data()
      if (l && l.bookingId !== bookingId && now - Number(l.at || 0) < DUPLICATE_WINDOW_MS) {
        tx.set(slotRef, { ...base, kind: 'duplicate_suppressed', reason: `same guest, listing and time as ${l.bookingId}` })
        return 'duplicate of a booking announced a moment ago'
      }
      tx.set(slotRef, { ...base, kind: 'sending', to, template: template.name, lang })
      tx.set(lockRef, { at: now, bookingId, waKind: kind })
      return null
    })
    if (claim) return out({ skipped: claim })

    try {
      const sent = await sendWhatsApp({ to, contentSid: template.sid, variables, slot })
      // merge: a delivery report can land before this write.
      await slotRef.set({ ...base, kind: `wa_${kind}`, to, template: template.name, lang, sid: sent.sid }, { merge: true })
      return out({ sent: true, to: maskPhone(to), template: `${template.name} (${lang})` })
    } catch (e) {
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200)
      console.error('whatsapp send failed', bookingId, kind, reason)
      // Twilio refused it, so nothing reached the partner: the slot may be tried again.
      // A timeout is different — the message may have gone — so that slot stays claimed.
      const refused = /^twilio \d/.test(reason)
      await slotRef.set({ ...base, kind: refused ? 'send_failed' : 'sending', reason, to, template: template.name, lang }).catch(() => {})
      return out({ failed: reason, to: maskPhone(to) })
    }
  } catch (e) {
    const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200)
    console.error('whatsapp alert failed', bookingId, kind, reason)
    return out({ failed: reason })
  }
}

// ── The scheduled check ─────────────────────────────────────────────────────
const HOUR = 3600 * 1000
const REMIND_AFTER_MS = 12 * HOUR
const SETTLE_MS = 5 * 60 * 1000       // give the event path time to send first
const MAX_PER_RUN = 20
/** 22:00–07:00 in Dakar (UTC+0, no summer time). */
export const quietHours = (now: number) => { const h = new Date(now).getUTCHours(); return h >= 22 || h < 7 }

/** What the scheduled check adds on WhatsApp, for bookings still waiting on
 *  the partner: the request if the event path missed it, and one reminder
 *  after 12 hours. Nothing is sent about a booking that is already answered,
 *  already past, or (reminders) at night. */
export async function whatsappBackstop(db: Db, rows: { id: string; b: Doc }[], providers: Map<string, Doc>, companies: Map<string, Doc>, opts: { dry?: boolean; now?: number } = {}): Promise<(WaResult & { booking: string })[]> {
  if (!whatsappConfig().ready) return []
  const now = opts.now ?? Date.now()
  const jobs: { id: string; b: Doc; kind: WaKind; slot: string }[] = []
  for (const { id, b } of rows) {
    if (b.status !== 'pending' || isUnpaidCheckoutStub(b)) continue
    const created = b.createdAt?.toMillis?.() ?? 0
    const at = b.scheduledFor?.toMillis?.() ?? 0
    if (!created || (at && at < now)) continue
    const age = now - created
    if (age >= REMIND_AFTER_MS) {
      // The partner already answered with another time: the ball is with the guest.
      if (b.proposedTime?.status === 'open' || quietHours(now)) continue
      jobs.push({ id, b, kind: 'reminder', slot: `${id}_reminder_wa` })
    } else if (age >= SETTLE_MS) {
      jobs.push({ id, b, kind: 'request', slot: `${id}_created_partner_wa` })
    }
  }
  if (jobs.length === 0) return []
  const logs = await db.getAll(...jobs.map((j) => db.collection('email_log').doc(j.slot)))
  const results: (WaResult & { booking: string })[] = []
  for (const [i, j] of jobs.entries()) {
    if (j.kind === 'request') await alertWatchersWhatsApp(db, { bookingId: j.id, b: j.b, kind: 'request', company: companies.get(j.b.companyId), via: 'backstop', dry: opts.dry, now })
    if (slotSettled(logs[i]?.data())) continue
    if (results.length >= MAX_PER_RUN) break
    const r = await alertPartnerWhatsApp(db, { bookingId: j.id, b: j.b, kind: j.kind, slot: j.slot, provider: providers.get(j.b.providerId), company: companies.get(j.b.companyId), via: 'backstop', dry: opts.dry, now })
    results.push({ booking: j.id, ...r })
  }
  return results
}

// ── Palmera's own copy of every reservation ────────────────────────────────
// Jordan (Dec 14): Palmera must know about every reservation at every
// business, so it can ring the business itself ("did you see this one?").
// The people in `admin_settings/whatsapp_watch` (server only: no client rule
// opens it; managed in Admin > Notifications) get the partner's own alert,
// with the business and what was picked added to the listing's name, and
// without the Confirm / Decline buttons. One message per reservation each.
export interface Watcher { phone: string; name: string; lang: MailLang }
const WATCH_DOC = ['admin_settings', 'whatsapp_watch'] as const
export const MAX_WATCHERS = 5
export async function getWatchers(db: Db): Promise<Watcher[]> {
  const d = (await db.collection(WATCH_DOC[0]).doc(WATCH_DOC[1]).get()).data()
  return (Array.isArray(d?.numbers) ? d.numbers : []).flatMap((w: Doc) => {
    const phone = sendableWhatsApp(w?.phone)
    return phone ? [{ phone, name: String(w?.name || '').slice(0, 60), lang: w?.lang === 'fr' ? 'fr' as const : 'en' as const }] : []
  })
}
export async function saveWatchers(db: Db, list: Watcher[], by: string) {
  await db.collection(WATCH_DOC[0]).doc(WATCH_DOC[1]).set({ numbers: list.slice(0, MAX_WATCHERS), updatedAt: FieldValue.serverTimestamp(), updatedBy: by })
}
/** "Launch Party · Palmera Nights (Table VIP ×1, Bottle ×2)" */
export function watchTitle(b: Doc, company: Doc | undefined): string {
  const picks = (Array.isArray(b.selections) ? b.selections : []).map((x: Doc) => {
    const n = String(x?.name || x?.title || x?.label || '').trim()
    const q = Number(x?.quantity ?? x?.qty ?? 1) || 1
    return n ? (q > 1 ? `${n} ×${q}` : n) : ''
  }).filter(Boolean).join(', ')
  const business = String(company?.name || b.provider || '').trim()
  return value(`${b.title || 'Palmera'}${business ? ` · ${business}` : ''}${picks ? ` (${picks})` : ''}`, 160, 'Palmera')
}
export async function alertWatchersWhatsApp(db: Db, a: { bookingId: string; b: Doc; kind: 'request' | 'confirmed' | 'cancelled'; company: Doc | undefined; via?: string; dry?: boolean; now?: number; /** Send to these people instead of Palmera's watchers (a venue's staff). */ recipients?: Watcher[]; /** Names the slot, so one order is one message per person. */ tag?: string; /** An order made at the event: how the table was booked says nothing about it. */ noSource?: boolean }): Promise<WaResult[]> {
  const out: WaResult[] = []
  try {
    if (!whatsappConfig().ready) return out
    const watchers = a.recipients ?? await getWatchers(db)
    const tag = (a.tag || 'watch').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || 'watch'
    if (watchers.length === 0) return out
    const { bookingId, b, kind } = a
    const now = a.now ?? Date.now()
    const list = await whatsappTemplates()
    for (const w of watchers) {
      const slot = `${bookingId}_${tag}_${createHash('sha1').update(w.phone).digest('hex').slice(0, 10)}_wa`
      const slotRef = db.collection('email_log').doc(slot)
      const base = { channel: 'whatsapp', bookingId, title: b.title ?? null, party: partyKey(b), sentAt: new Date(now), watch: true, ...(a.recipients ? { staff: true } : {}), ...(a.via ? { via: a.via } : {}) }
      try {
        const picked = pickTemplate(list, kind, w.lang, bookingHasTotal(b), { buttons: false })
        if (!picked.template) { out.push({ kind, skipped: picked.reason }); continue }
        const template = picked.template
        const variables = { ...whatsappVariables(kind, b, w.lang, picked.withTotal), 2: a.noSource ? watchTitle(b, a.company) : withSource(watchTitle(b, a.company), b, w.lang) }
        if (a.dry) { out.push({ kind, skipped: 'dry run', to: maskPhone(w.phone), template: `${template.name} (${w.lang})` }); continue }
        // Claim before sending: an event retry and the daily check must not both send.
        const claimed = await db.runTransaction(async (tx) => {
          if (slotSettled((await tx.get(slotRef)).data())) return false
          tx.set(slotRef, { ...base, kind: 'sending', to: w.phone, template: template.name, lang: w.lang })
          return true
        })
        if (!claimed) { out.push({ kind, skipped: 'already sent' }); continue }
        try {
          const sent = await sendWhatsApp({ to: w.phone, contentSid: template.sid, variables, slot })
          await slotRef.set({ ...base, kind: 'wa_watch', to: w.phone, template: template.name, lang: w.lang, sid: sent.sid }, { merge: true })
          out.push({ kind, sent: true, to: maskPhone(w.phone), template: `${template.name} (${w.lang})` })
        } catch (e) {
          const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200)
          console.error('whatsapp watch send failed', bookingId, reason)
          await slotRef.set({ ...base, kind: /^twilio \d/.test(reason) ? 'send_failed' : 'sending', reason, to: w.phone, template: template.name, lang: w.lang }).catch(() => {})
          out.push({ kind, failed: reason, to: maskPhone(w.phone) })
        }
      } catch (e) { out.push({ kind, failed: (e instanceof Error ? e.message : String(e)).slice(0, 200) }) }
    }
  } catch (e) { console.error('whatsapp watch failed', a.bookingId, e) }
  return out
}

// ── Delivery reports ────────────────────────────────────────────────────────
const RANK: Record<string, number> = { accepted: 1, queued: 1, sending: 2, sent: 3, delivered: 4, read: 5 }
/** Whether a newly reported status should replace the one on record: reports
 *  arrive out of order, and "delivered" must not undo "read". */
export function deliveryAdvances(current: unknown, next: string): boolean {
  const cur = String(current || '')
  if (next === 'failed' || next === 'undelivered') return !(RANK[cur] >= RANK.delivered)
  if (!(next in RANK)) return false
  return cur === 'failed' || cur === 'undelivered' ? RANK[next] >= RANK.delivered : (RANK[next] ?? 0) > (RANK[cur] ?? 0)
}

// ── When a partner answers ──────────────────────────────────────────────────
/** Twilio's `X-Twilio-Signature`: HMAC-SHA1, keyed with the account's Auth
 *  Token, over the address it called followed by every posted field, name
 *  then value, in name order. False when the token is not configured. */
export function twilioSignatureValid(url: string, params: Record<string, string>, signature: string | null): boolean {
  const token = (process.env.TWILIO_AUTH_TOKEN || '').trim()
  if (!token || !signature) return false
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('')
  const want = Buffer.from(createHmac('sha1', token).update(Buffer.from(data, 'utf-8')).digest('base64'))
  const got = Buffer.from(signature)
  return want.length === got.length && timingSafeEqual(want, got)
}

// ── Confirm / Decline buttons ───────────────────────────────────────────────
// The request and reminder templates named `…_reply` carry two quick-reply
// buttons whose hidden ids are `confirm:{{n}}` and `decline:{{n}}`, n being
// the value after the visible ones. We fill it with the booking id and a
// signature only we can make, and WhatsApp hands it back when the partner
// taps. A tap changes nothing: we ask "are you sure?" and only a typed yes
// within 15 minutes answers the booking, exactly as the dashboard buttons do:
// one status write, which the app's own function turns into the guest's
// notification and, on a decline, the refund.
const actionSig = (bookingId: string) => statusToken(`action:${bookingId}`)
/** What the buttons of an alert about this booking carry; '' when unsigned. */
export const actionRef = (bookingId: string) => { const k = actionSig(bookingId); return k ? `${bookingId}.${k}` : '' }
export function parseAction(payload: unknown): { action: 'confirm' | 'decline'; bookingId: string } | null {
  const m = /^(confirm|decline):([A-Za-z0-9_-]{2,64})\.([A-Za-z0-9_-]{6,128})$/.exec(String(payload ?? '').trim())
  if (!m || !statusTokenMatches(`action:${m[2]}`, m[3])) return null
  return { action: m[1] as 'confirm' | 'decline', bookingId: m[2] }
}
export const TEST_BOOKING_ID = 'test'

const ACTION_TEXT: Record<MailLang, Record<string, (what: string) => string>> = {
  fr: {
    confirmed: (w) => `Confirmé : ${w}. Le client est prévenu.`,
    declined: (w) => `Refusé : ${w}. Le client est prévenu.`,
    declined_paid: (w) => `Refusé : ${w}. Le client est prévenu et sera remboursé sous 48 heures.`,
    already_confirmed: (w) => `Cette demande est déjà confirmée : ${w}.`,
    already_declined: (w) => `Cette demande a déjà été refusée : ${w}.`,
    already_cancelled: (w) => `Le client a annulé cette demande : ${w}.`,
    already_other: (w) => `Cette demande n’est plus en attente : ${w}. Détails : ${RESERVATIONS}`,
    ask_confirm: (w) => `Confirmer cette demande ? ${w}. Répondez OUI pour valider, NON pour ne rien changer.`,
    ask_decline: (w) => `Refuser cette demande ? ${w}. Répondez OUI pour refuser, NON pour ne rien changer.`,
    ask_decline_paid: (w) => `Refuser cette demande ? ${w}. Le client sera remboursé. Répondez OUI pour refuser, NON pour ne rien changer.`,
    expired: () => 'Trop tard pour cette réponse. Touchez à nouveau Confirmer ou Refuser sur la demande.',
    kept: (w) => `Rien n’a changé : ${w}. La demande attend toujours votre réponse.`,
    not_yours: () => `Ce numéro ne peut pas répondre à cette demande. Ouvrez ${RESERVATIONS}`,
    test: () => 'Ceci était un message test. Rien n’a été modifié.',
    failed: () => `La réponse n’a pas pu être enregistrée. Répondez ici : ${RESERVATIONS}`,
  },
  en: {
    confirmed: (w) => `Confirmed: ${w}. The guest has been told.`,
    declined: (w) => `Declined: ${w}. The guest has been told.`,
    declined_paid: (w) => `Declined: ${w}. The guest has been told and will be refunded within 48 hours.`,
    already_confirmed: (w) => `This request is already confirmed: ${w}.`,
    already_declined: (w) => `This request was already declined: ${w}.`,
    already_cancelled: (w) => `The guest cancelled this request: ${w}.`,
    already_other: (w) => `This request is no longer waiting: ${w}. Details: ${RESERVATIONS}`,
    ask_confirm: (w) => `Confirm this request? ${w}. Reply YES to confirm, NO to leave it as it is.`,
    ask_decline: (w) => `Decline this request? ${w}. Reply YES to decline, NO to leave it as it is.`,
    ask_decline_paid: (w) => `Decline this request? ${w}. The guest will be refunded. Reply YES to decline, NO to leave it as it is.`,
    expired: () => 'That answer came too late. Tap Confirm or Decline on the request again.',
    kept: (w) => `Nothing changed: ${w}. The request is still waiting for your answer.`,
    not_yours: () => `This number cannot answer that request. Open ${RESERVATIONS}`,
    test: () => 'This was a test message. Nothing was changed.',
    failed: () => `Your answer could not be saved. Answer here instead: ${RESERVATIONS}`,
  },
}

/** How long a tap waits for its "yes". */
export const INTENT_MS = 15 * 60 * 1000
const intentRef = (db: Db, from: string) => db.collection('email_log').doc(`waintent_${createHash('sha1').update(from).digest('hex').slice(0, 24)}`)
const YES = /^\s*(oui|yes|ok|okay|d'accord|ouais|y|o)\b/i
const NO = /^\s*(non|no|n|annuler|cancel)\b/i

/** Who a booking belongs to, and whether this number may answer for it. */
async function actionContext(db: Db, from: string, bookingId: string) {
  const ref = db.collection('bookings').doc(bookingId)
  const b = bookingId === TEST_BOOKING_ID ? undefined : (await ref.get()).data()
  const [company, provider] = b ? await Promise.all([
    b.companyId ? db.collection('companies').doc(String(b.companyId)).get().then((d) => d.data()) : undefined,
    b.providerId ? db.collection('providers').doc(String(b.providerId)).get().then((d) => d.data()) : undefined,
  ]) : [undefined, undefined]
  const mine = !!b && [company?.operations?.opsContactWhatsapp, company?.whatsapp, provider?.whatsapp].some((n) => sendableWhatsApp(n) === from)
  return { ref, b, company, provider, mine }
}
const describe = (b: Doc, lang: MailLang) => `${value(b.customerName, 60, lang === 'fr' ? 'un client' : 'a guest')}, ${value(b.title, 80, 'Palmera')}, ${whenWhatsApp(b, lang)}`
const settled = (status: unknown) => (['confirmed', 'declined', 'cancelled'].includes(String(status)) ? `already_${status}` : 'already_other')
const logInbound = (db: Db, params: Record<string, string>, now: number, row: Doc) => {
  const sid = /^[A-Za-z0-9]{10,64}$/.test(params.MessageSid || '') ? params.MessageSid : String(now)
  return db.collection('email_log').doc(`wain_${sid}`).set({ channel: 'whatsapp', kind: 'wa_reply', autoReplied: true, sentAt: new Date(now), ...row }).catch(() => {})
}

/** Step one: a tap on Confirm or Decline. Nothing changes yet. Only a number
 *  on file for that business may answer, and only for a request still
 *  waiting; then we ask for a "yes" and remember what it would do. */
async function answerButton(db: Db, from: string, tapped: { action: 'confirm' | 'decline'; bookingId: string }, params: Record<string, string>, now: number): Promise<{ reply?: string }> {
  const { action, bookingId } = tapped
  const { b, company, provider, mine } = await actionContext(db, from, bookingId)
  const lang = b ? partnerLang(provider) : (/^(confirm|decline)$/i.test((params.ButtonText || '').trim()) ? 'en' : 'fr')
  const T = ACTION_TEXT[lang]
  const what = b ? describe(b, lang) : ''
  let result = 'test'
  if (b) {
    result = !mine ? 'not_yours' : b.status !== 'pending' ? settled(b.status) : `ask_${action}${action === 'decline' && bookingHasTotal(b) ? '_paid' : ''}`
    if (result.startsWith('ask_')) await intentRef(db, from).set({ action, bookingId, at: now })
  }
  await logInbound(db, params, now, { to: from, title: company?.name ?? b?.title ?? null, body: value(params.ButtonText || params.Body, 60, action), action, result, bookingId })
  return { reply: (T[result] ?? T.failed)(what) }
}

/** Step two: the typed answer to "are you sure?". Returns nothing when this
 *  number has no question waiting, so the message is handled as any other. */
async function answerIntent(db: Db, from: string, params: Record<string, string>, now: number): Promise<{ reply?: string } | null> {
  const body = String(params.Body || '')
  const yes = YES.test(body); const no = !yes && NO.test(body)
  if (!yes && !no) return null
  const gate = intentRef(db, from)
  const intent = (await gate.get()).data()
  if (!intent) return null
  if (now - Number(intent.at || 0) > INTENT_MS) {
    // Too late to count as the answer: say so once, and forget the question.
    await gate.delete().catch(() => {})
    return yes ? { reply: ACTION_TEXT[/^\s*(yes|ok|okay|y)\b/i.test(body) ? 'en' : 'fr'].expired('') } : null
  }
  const action = intent.action === 'decline' ? 'decline' : 'confirm'
  const bookingId = String(intent.bookingId || '')
  const { ref, b, company, provider, mine } = await actionContext(db, from, bookingId)
  if (!b) return null
  const lang = partnerLang(provider)
  const T = ACTION_TEXT[lang]
  let result = 'kept'
  if (!mine) result = 'not_yours'
  else if (yes) {
    const status = action === 'confirm' ? 'confirmed' : 'declined'
    result = await db.runTransaction(async (tx) => {
      const [cur, open] = await Promise.all([tx.get(ref), tx.get(gate)])
      // The question is answered once: a second "yes" finds it gone.
      if (!open.exists || open.data()?.bookingId !== bookingId) return 'kept'
      tx.delete(gate)
      const c = cur.data()
      if (!c) return 'failed'
      if (c.status !== 'pending') return settled(c.status)
      // The same write as the dashboard's Confirm / Decline, plus how it was answered.
      tx.update(ref, { status, ...(status === 'confirmed' ? { confirmedAt: FieldValue.serverTimestamp() } : {}), respondedVia: 'whatsapp', respondedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
      return status === 'declined' && bookingHasTotal(c) ? 'declined_paid' : status
    }).catch((e) => { console.error('whatsapp action failed', bookingId, action, e); return 'failed' })
  } else await gate.delete().catch(() => {})
  await logInbound(db, params, now, { to: from, title: company?.name ?? b.title ?? null, body: value(body, 60, yes ? 'yes' : 'no'), action, result, bookingId })
  return { reply: (T[result] ?? T.failed)(describe(b, lang)) }
}

export const AUTO_REPLY_EVERY_MS = 24 * HOUR
const RESERVATIONS = `${SITE}/partner/reservations`
export const autoReplyText = (lang: MailLang) => lang === 'fr'
  ? `Merci pour votre message. Ce numéro envoie uniquement les alertes de réservation Palmera et les réponses ne sont pas lues. Pour confirmer ou refuser une demande : ${RESERVATIONS}`
  : `Thanks for your message. This number only sends Palmera booking alerts, and replies are not read. To confirm or decline a request: ${RESERVATIONS}`

/** An incoming WhatsApp message, already verified as Twilio's. Keeps it in
 *  the log for the admins and returns the automatic answer, or none when
 *  this number was answered in the last 24 hours (two auto-responders must
 *  not be able to talk to each other all night). */
export async function answerInboundWhatsApp(db: Db, params: Record<string, string>, now = Date.now()): Promise<{ reply?: string }> {
  const from = sendableWhatsApp(String(params.From || '').replace(/^whatsapp:/, ''))
  if (!from) return {}
  const tapped = parseAction(params.ButtonPayload)
  if (tapped) return answerButton(db, from, tapped, params, now)
  const answered = await answerIntent(db, from, params, now)
  if (answered) return answered
  // Whose number is it? Two small collections; replies are rare.
  const [companies, providers] = await Promise.all([db.collection('companies').get(), db.collection('providers').get()])
  const company = companies.docs.find((d) => { const c = d.data(); return [c.operations?.opsContactWhatsapp, c.whatsapp].some((n) => sendableWhatsApp(n) === from) })
  const provider = (company ? providers.docs.find((d) => d.id === company.data().providerId) : providers.docs.find((d) => sendableWhatsApp(d.data().whatsapp) === from))?.data()

  const gate = db.collection('email_log').doc(`wareply_${createHash('sha1').update(from).digest('hex').slice(0, 24)}`)
  const answer = await db.runTransaction(async (tx) => {
    const last = Number((await tx.get(gate)).data()?.at || 0)
    if (now - last < AUTO_REPLY_EVERY_MS) return false
    tx.set(gate, { at: now })
    return true
  })
  const sid = /^[A-Za-z0-9]{10,64}$/.test(params.MessageSid || '') ? params.MessageSid : String(now)
  await db.collection('email_log').doc(`wain_${sid}`).set({
    channel: 'whatsapp', kind: 'wa_reply', to: from,
    title: company?.data().name ?? provider?.fullName ?? null,
    body: value(params.Body, 500, Number(params.NumMedia) > 0 ? '(photo or file)' : '(empty)'),
    autoReplied: answer, sentAt: new Date(now),
  })
  return answer ? { reply: autoReplyText(partnerLang(provider)) } : {}
}

// ── A venue's staff (Jordan, Dec 19 #47) ────────────────────────────────────
// Bartenders and waiters get a message for every table booked or drink
// bought at their business: the same approved template as Palmera's own
// copy, with what was bought in the listing's place. The numbers live in
// companies/{id}/private/staff_contacts (src/lib/staff-contacts.ts).
const ENTRY_ONLY = /\b(rsvp|entry|entr[ée]e|ticket|billet)\b/i
/** The picks a bartender or waiter acts on: tables and paid drinks, not entry. */
export function staffPicks(b: Doc): Doc[] {
  return (Array.isArray(b.selections) ? b.selections : []).filter((x: Doc) => {
    const n = String(x?.name || '').trim()
    if (!n) return false
    return /\btable\b/i.test(n) || /bottle|bouteille/i.test(n) || ((Number(x?.price) || 0) > 0 && !ENTRY_ONLY.test(n)) || /unlimited|illimit|cocktail/i.test(n)
  })
}
export async function alertStaffWhatsApp(db: Db, a: { bookingId: string; b: Doc; company: Doc | undefined; companyId: string; items?: Doc[]; orderId?: string; dry?: boolean }): Promise<WaResult[]> {
  try {
    if (!whatsappConfig().ready || !a.companyId) return []
    const picks = a.items ?? staffPicks(a.b)
    if (picks.length === 0) return []
    const d = (await db.collection('companies').doc(a.companyId).collection('private').doc('staff_contacts').get()).data()
    const recipients: Watcher[] = (Array.isArray(d?.list) ? d.list : []).flatMap((s: Doc) => {
      const phone = sendableWhatsApp(s?.phone)
      return phone && (s?.role === 'bartender' || s?.role === 'waiter') ? [{ phone, name: String(s?.name || '').slice(0, 60), lang: 'fr' as const }] : []
    })
    if (recipients.length === 0) return []
    const first = String(a.b.customerName || '').trim().split(/\s+/)[0] || ''
    return await alertWatchersWhatsApp(db, { bookingId: a.bookingId, b: { ...a.b, customerName: first || a.b.customerName, selections: picks }, kind: 'confirmed', company: a.company, dry: a.dry, recipients, tag: a.orderId ? `staff_${a.orderId}` : 'staff', noSource: !!a.orderId })
  } catch (e) { console.error('whatsapp staff failed', a.bookingId, e); return [] }
}

/** The business's other numbers (Dec 21 #53, item 106): the same booking news
 *  its own contact gets (request, confirmed, cancelled), for the kinds each
 *  number has switched on. One message per number per kind. */
export async function alertAllBookingsWhatsApp(db: Db, a: { bookingId: string; b: Doc; kind: 'request' | 'confirmed' | 'cancelled'; company: Doc | undefined; companyId: string; /** Given: the number alertPartnerWhatsApp writes to is not written to twice. */ provider?: Doc; dry?: boolean }): Promise<WaResult[]> {
  try {
    if (!whatsappConfig().ready || !a.companyId) return []
    const already = a.provider && !partnerWhatsAppOff(a.provider) ? alertWhatsApp(a.provider, a.company) : ''
    const recipients: Watcher[] = (await numbersOf(db, a.companyId))
      .filter((r) => r.phone !== already && alertsOf(r)[alertKeyOf(a.kind)])
      .map((r) => ({ phone: r.phone, name: r.name || r.label, lang: 'fr' as const }))
    if (recipients.length === 0) return []
    return await alertWatchersWhatsApp(db, { bookingId: a.bookingId, b: a.b, kind: a.kind, company: a.company, dry: a.dry, recipients, tag: `all_${a.kind}` })
  } catch (e) { console.error('whatsapp all-bookings failed', a.bookingId, e); return [] }
}

// ── Payouts, to the numbers that ask for them (item 106) ────────────────────
/** Whether WhatsApp has approved the payout message. */
export async function payoutMessageReady(): Promise<boolean> {
  try { return whatsappConfig().ready && templateSendable((await whatsappTemplates()).find((t) => t.name === PAYOUT_TEMPLATE && t.lang === 'fr')) } catch { return false }
}
/** One message per number per payout, never repeated. Never throws. */
export async function alertPayoutWhatsApp(db: Db, a: { payoutId: string; pay: Doc; company: Doc | undefined }): Promise<{ sent: number; skipped?: string }> {
  try {
    if (!whatsappConfig().ready) return { sent: 0, skipped: 'WhatsApp not configured' }
    const to = (await numbersOf(db, a.pay.companyId)).filter((r) => alertsOf(r).payouts)
    if (to.length === 0) return { sent: 0, skipped: 'no number asks for payouts' }
    const template = (await whatsappTemplates()).find((t) => t.name === PAYOUT_TEMPLATE && t.lang === 'fr')
    if (!template || !templateSendable(template)) return { sent: 0, skipped: `template ${PAYOUT_TEMPLATE} (fr) is not approved yet` }
    const day = (v: unknown) => { const d = v instanceof Date ? v : (v as { toDate?: () => Date } | null)?.toDate?.(); return d ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : '' }
    const variables = {
      1: value(a.company?.name, 80, 'votre établissement'),
      2: value(`${fmtXof(Number(a.pay.netAmount) || 0)} F CFA`, 40, '—'),
      3: value([day(a.pay.periodStart), day(a.pay.periodEnd)].filter(Boolean).join(' au '), 60, '—'),
      4: value(a.pay.reference, 60, '—'),
    }
    let sent = 0
    for (const r of to) {
      const slot = `${a.payoutId}_payout_${createHash('sha1').update(r.phone).digest('hex').slice(0, 10)}_wa`
      const slotRef = db.collection('email_log').doc(slot)
      const base = { channel: 'whatsapp', payoutId: a.payoutId, title: a.company?.name ?? null, to: r.phone, template: template.name, lang: 'fr', sentAt: new Date(), staff: true }
      const claimed = await db.runTransaction(async (tx) => {
        if (slotSettled((await tx.get(slotRef)).data())) return false
        tx.set(slotRef, { ...base, kind: 'sending' })
        return true
      })
      if (!claimed) continue
      try {
        const m = await sendWhatsApp({ to: r.phone, contentSid: template.sid, variables, slot })
        await slotRef.set({ ...base, kind: 'wa_payout', sid: m.sid }, { merge: true })
        sent++
      } catch (e) {
        const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200)
        console.error('whatsapp payout failed', a.payoutId, reason)
        await slotRef.set({ ...base, kind: /^twilio \d/.test(reason) ? 'send_failed' : 'sending', reason }).catch(() => {})
      }
    }
    return { sent }
  } catch (e) { console.error('whatsapp payout failed', a.payoutId, e); return { sent: 0, skipped: 'failed' } }
}
