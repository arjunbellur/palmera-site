// A business's own client list, and inviting people on it to book (Jordan,
// #70). Server only; no client reads or writes any of this.
//   client_lists/{companyId}                 counters, last check against the app
//   client_lists/{companyId}/clients/{id}    { name, phone, email, onApp, uids }
//   client_lists/{companyId}/campaigns/{id}  what was sent, by whom, and that the
//                                            business said its clients agreed
//   client_invites/{code}                    one email: sent, opened, stop token
//   client_invite_days/{YYYY-MM-DD}          how many went out that day
//   admin_settings/client_invites            { live, perDay, perList }
// The business sees yes or no for "on Palmera" and never anything else about a
// member. Nothing is sent until an admin turns `live` on.
import { createHash, randomBytes } from 'crypto'
import { adminDb } from './firebase-admin'
import { cleanEmail, cleanPhone, mergeClients, parseCsv, rowsToClients, type ClientIn, type ClientRec } from './client-list-parse'
import { XlsxError, readXlsx } from './xlsx-read'
import { clientInvite, SITE, type MailLang } from './email-templates'
import { isTakenDown, onWebsite } from './listing-window'

type Doc = FirebaseFirestore.DocumentData
export class ClientListError extends Error { constructor(message: string, public status = 400) { super(message) } }
const DAY = 86_400_000
export const LIST_MAX = 2000, FILE_MAX = 3 * 1024 * 1024
const PER_RUN = 15, SEND_MAX = 500, AGAIN_AFTER = 7 * DAY
const PER_DAY = [50, 200, 1000], PER_LIST = [50, 200, 500]
const LIST = (companyId: string) => adminDb().collection('client_lists').doc(companyId)
const CLIENTS = (companyId: string) => LIST(companyId).collection('clients')
const INVITES = () => adminDb().collection('client_invites')
const STOPS = () => adminDb().collection('app_invite_stops')
const SETTINGS = () => adminDb().collection('admin_settings').doc('client_invites')
const ms = (v: unknown): number | null => (v instanceof Date ? v.getTime() : (v as { toMillis?: () => number } | null)?.toMillis?.() ?? null)
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10)     // Dakar is on UTC all year

// ── the switch ──────────────────────────────────────────────────────────────
export interface InviteLimits { live: boolean; perDay: number; perList: number }
export async function clientInviteSettings(): Promise<InviteLimits> {
  const d = (await SETTINGS().get()).data()
  return { live: d?.live === true, perDay: PER_DAY.includes(d?.perDay) ? d!.perDay : PER_DAY[0], perList: PER_LIST.includes(d?.perList) ? d!.perList : PER_LIST[1] }
}
export async function saveClientInviteSettings(b: { live?: unknown; perDay?: unknown; perList?: unknown }, by: string): Promise<InviteLimits> {
  const cur = await clientInviteSettings()
  const next = { live: typeof b.live === 'boolean' ? b.live : cur.live, perDay: PER_DAY.includes(b.perDay as number) ? b.perDay as number : cur.perDay, perList: PER_LIST.includes(b.perList as number) ? b.perList as number : cur.perList }
  await SETTINGS().set({ ...next, updatedAt: new Date(), updatedBy: by }, { merge: true })
  if (next.live !== cur.live) await adminDb().collection('admin_actions').add({ kind: next.live ? 'client_invites_on' : 'client_invites_off', by, at: new Date() })
  return next
}

// ── the list ────────────────────────────────────────────────────────────────
interface Stored extends ClientRec { onApp: boolean; uids: string[]; lastInviteAt: number | null }
const stored = (id: string, d: Doc): Stored => ({ id, name: String(d.name || ''), phone: String(d.phone || ''), email: String(d.email || ''), onApp: d.onApp === true, uids: Array.isArray(d.uids) ? d.uids : [], lastInviteAt: ms(d.lastInviteAt) })
const load = async (companyId: string) => (await CLIENTS(companyId).get()).docs.map((d) => stored(d.id, d.data()))

/** Who already has a Palmera profile, by phone or email. `uids` holds only
 *  accounts that proved the phone or email, and never leaves the server. */
async function onPalmera(list: ClientIn[]): Promise<{ onApp: boolean; uids: string[] }[]> {
  const { getAuth } = await import('firebase-admin/auth')
  adminDb()
  const asks = [...new Set(list.flatMap((c) => [c.email && `e${c.email}`, c.phone && `p${c.phone}`]).filter(Boolean))]
  const byKey = new Map<string, { uid: string; proven: boolean }>()
  for (const part of chunks(asks, 100)) {
    const { users } = await getAuth().getUsers(part.map((k) => (k[0] === 'e' ? { email: k.slice(1) } : { phoneNumber: k.slice(1) })))
    for (const u of users) {
      if (u.email) byKey.set(`e${u.email.toLowerCase()}`, { uid: u.uid, proven: u.emailVerified })
      if (u.phoneNumber) byKey.set(`p${u.phoneNumber}`, { uid: u.uid, proven: true })
    }
  }
  // A business login without a profile is not the app.
  const real = new Set<string>()
  for (const part of chunks([...new Set([...byKey.values()].map((u) => u.uid))], 300))
    for (const s of await adminDb().getAll(...part.map((u) => adminDb().collection('profiles').doc(u)))) if (s.exists) real.add(s.id)
  return list.map((c) => {
    const hits = [c.email && byKey.get(`e${c.email}`), c.phone && byKey.get(`p${c.phone}`)].filter((u): u is { uid: string; proven: boolean } => !!u && real.has(u.uid))
    return { onApp: hits.length > 0, uids: [...new Set(hits.filter((u) => u.proven).map((u) => u.uid))] }
  })
}

/** A file as it was chosen (base64), or what was pasted. */
export function readClients(b: { file?: unknown; text?: unknown }): { clients: ClientIn[]; skipped: number } {
  let rows: string[][]
  if (typeof b.file === 'string' && b.file) {
    if (b.file.length > (FILE_MAX * 4) / 3 + 8) throw new ClientListError('That file is too large (3 MB at most).', 413)
    const buf = Buffer.from(b.file, 'base64')
    if (buf.length === 0) throw new ClientListError('That file is empty.')
    if (buf.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) throw new ClientListError('That is an old Excel file. Save it as .xlsx or CSV.')
    if (buf[0] === 0x50 && buf[1] === 0x4b) {
      try { rows = readXlsx(buf, LIST_MAX + 1000) } catch (e) { if (e instanceof XlsxError) throw new ClientListError('That file could not be read. Save it as .xlsx or CSV.'); throw e }
    } else {
      if (buf.subarray(0, 5).toString('latin1') === '%PDF-' || (buf.includes(0) && buf[0] !== 0xff && buf[0] !== 0xfe)) throw new ClientListError('Only Excel (.xlsx) and CSV files can be added.', 415)
      const enc = buf[0] === 0xff && buf[1] === 0xfe ? 'utf-16le' : buf[0] === 0xfe && buf[1] === 0xff ? 'utf-16be' : null
      let s: string
      try { s = new TextDecoder(enc ?? 'utf-8', { fatal: !enc }).decode(buf) } catch { s = new TextDecoder('windows-1252').decode(buf) }   // Excel's plain "CSV"
      rows = parseCsv(s, LIST_MAX + 1000)
    }
  } else rows = parseCsv(String(b.text ?? '').slice(0, FILE_MAX), LIST_MAX + 1000)
  const r = rowsToClients(rows)
  if (!r.clients.length) throw new ClientListError('No phone or email was found.')
  return r
}

export async function importClients(a: { companyId: string; by: string; clients: ClientIn[]; now?: number }): Promise<{ added: number; duplicates: number; total: number }> {
  const now = a.now ?? Date.now(), db = adminDb()
  const before = await load(a.companyId)
  // The id comes from the person, so the same file added twice at once is one list.
  const m = mergeClients<Stored>(before, a.clients, (c) => ({ ...c, id: sha(`${a.companyId}|${c.email || c.phone}`).slice(0, 24), onApp: false, uids: [], lastInviteAt: null }))
  if (m.list.length > LIST_MAX) throw new ClientListError(`A list holds ${LIST_MAX} clients.`)
  const had = new Set(before.map((c) => c.id)), touched = m.list.filter((c) => m.changed.has(c.id))
  const app = await onPalmera(touched)
  const writes = [
    ...touched.map((c, i) => (b: FirebaseFirestore.WriteBatch) => { b.set(CLIENTS(a.companyId).doc(c.id), { name: c.name, phone: c.phone, email: c.email, ...app[i], ...(had.has(c.id) ? {} : { addedAt: new Date(now) }), ...(c.lastInviteAt ? { lastInviteAt: new Date(c.lastInviteAt) } : {}) }, { merge: true }) }),
    ...[...m.removed].map((id) => (b: FirebaseFirestore.WriteBatch) => { b.delete(CLIENTS(a.companyId).doc(id)) }),
  ]
  for (const part of chunks(writes, 400)) { const b = db.batch(); part.forEach((w) => w(b)); await b.commit() }
  await LIST(a.companyId).set({ companyId: a.companyId, count: m.list.length, updatedAt: new Date(now), updatedBy: a.by, ...(before.length ? {} : { checkedAt: new Date(now) }) }, { merge: true })
  await db.collection('admin_actions').add({ kind: 'client_list_import', by: a.by, companyId: a.companyId, added: m.added, duplicates: m.duplicates, at: new Date(now) })
  return { added: m.added, duplicates: m.duplicates, total: m.list.length }
}

export async function removeClients(companyId: string, ids: unknown, by: string): Promise<number> {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((x) => /^[a-f0-9]{24}$/.test(x)).slice(0, LIST_MAX)
  if (!list.length) throw new ClientListError('Choose at least one client.')
  for (const part of chunks(list, 400)) { const b = adminDb().batch(); part.forEach((id) => b.delete(CLIENTS(companyId).doc(id))); await b.commit() }
  await LIST(companyId).set({ count: (await CLIENTS(companyId).get()).docs.length, updatedAt: new Date(), updatedBy: by }, { merge: true })
  await adminDb().collection('admin_actions').add({ kind: 'client_list_remove', by, companyId, count: list.length, at: new Date() })
  return list.length
}

/** Members behind chosen clients, for codes given to some people only. */
export async function uidsOfClients(companyId: string, ids: string[]): Promise<string[]> {
  const want = new Set(ids)
  return [...new Set((await load(companyId)).filter((c) => want.has(c.id)).flatMap((c) => c.uids))]
}

// ── what a screen shows ─────────────────────────────────────────────────────
export type ClientStatus = 'none' | 'waiting' | 'sent' | 'opened' | 'booked' | 'failed' | 'stopped'
export interface ClientRow { id: string; name: string; phone: string; email: string; onPalmera: boolean; status: ClientStatus }
export interface InviteListing { id: string; title: string }
export interface ClientListView {
  clients: ClientRow[]; onPalmera: number; sent: number; opened: number; booked: number; waiting: number
  live: boolean; leftToday: number; listings: InviteListing[]
}
/** Published, not over, and bookable: what an invite may link to. */
function bookable(e: Doc | undefined, companyId: string, now: number): boolean {
  if (!e || e.companyId !== companyId || e.status !== 'published' || e.demo === true || e.private === true || e.comingSoon === true || isTakenDown(e, now)) return false
  const start = e.scheduleType === 'one_time' ? ms(e.eventDate) : null
  return start === null || Math.max(ms(e.eventEnd) ?? 0, start) > now
}
/** The page where it can be booked: on the website without the app when the
 *  listing is sold there, else the listing's own link. */
export const bookingLink = (id: string, e: Doc) => `${SITE}/${onWebsite(e) && e.scheduleType === 'one_time' ? 'events' : 'l'}/${encodeURIComponent(id)}`

export async function readClientList(companyId: string, now = Date.now()): Promise<ClientListView> {
  const db = adminDb()
  const [list, meta, inv, books, exps, settings, day] = await Promise.all([
    load(companyId), LIST(companyId).get(), INVITES().where('companyId', '==', companyId).get(),
    db.collection('bookings').where('companyId', '==', companyId).select('customerId', 'customerEmail', 'customerPhone', 'status', 'createdAt').get(),
    db.collection('experiences').where('companyId', '==', companyId).get(), clientInviteSettings(), db.collection('client_invite_days').doc(dayKey(now)).get(),
  ])
  // Someone may have joined since the import: looked at again once a day.
  if (list.length && now - (ms(meta.data()?.checkedAt) ?? 0) > DAY) {
    const app = await onPalmera(list), b: [string, { onApp: boolean; uids: string[] }][] = []
    list.forEach((c, i) => { if (c.onApp !== app[i].onApp || c.uids.join() !== app[i].uids.join()) { Object.assign(c, app[i]); b.push([c.id, app[i]]) } })
    for (const part of chunks(b, 400)) { const w = db.batch(); part.forEach(([id, v]) => w.set(CLIENTS(companyId).doc(id), v, { merge: true })); await w.commit() }
    await LIST(companyId).set({ checkedAt: new Date(now) }, { merge: true })
  }
  const stops = new Set<string>()
  for (const part of chunks([...new Set(list.map((c) => c.email).filter(Boolean))], 300))
    for (const s of await db.getAll(...part.map((e) => STOPS().doc(sha(e))))) if (s.exists) stops.add(s.id)
  // The last booking of each person with this business, however they are known.
  const lastBooking = new Map<string, number>()
  for (const d of books.docs) {
    const b = d.data(), at = ms(b.createdAt) ?? 0
    if (['declined', 'cancelled', 'canceled', 'expired', 'pending_payment'].includes(String(b.status))) continue
    for (const k of [b.customerId && `u${b.customerId}`, cleanEmail(b.customerEmail) && `e${cleanEmail(b.customerEmail)}`, cleanPhone(b.customerPhone) && `p${cleanPhone(b.customerPhone)}`]) if (k) lastBooking.set(k, Math.max(at, lastBooking.get(k) ?? 0))
  }
  const by = new Map<string, Doc[]>()
  for (const d of inv.docs) { const v = d.data(); by.set(v.clientId, [...(by.get(v.clientId) ?? []), v]) }
  const out: ClientListView = { clients: [], onPalmera: 0, sent: 0, opened: 0, booked: 0, waiting: 0, live: settings.live, leftToday: 0,
    listings: exps.docs.filter((d) => bookable(d.data(), companyId, now)).map((d) => ({ id: d.id, title: String(d.data().title || '') })).sort((a, b) => a.title.localeCompare(b.title)) }
  for (const c of list) {
    const mine = by.get(c.id) ?? [], sent = mine.filter((v) => v.state === 'sent')
    const first = Math.min(...sent.map((v) => ms(v.sentAt) ?? Infinity))
    const booked = sent.length > 0 && [...c.uids.map((u) => `u${u}`), c.email && `e${c.email}`, c.phone && `p${c.phone}`].some((k) => k && (lastBooking.get(k) ?? 0) > first)
    const opened = booked || sent.some((v) => v.openedAt)
    const waiting = mine.some((v) => v.state === 'queued')
    if (c.onApp) out.onPalmera++
    if (sent.length) out.sent++
    if (opened) out.opened++
    if (booked) out.booked++
    if (waiting) out.waiting++
    out.clients.push({ id: c.id, name: c.name, phone: c.phone, email: c.email, onPalmera: c.onApp,
      status: booked ? 'booked' : c.email && stops.has(sha(c.email)) ? 'stopped' : waiting ? 'waiting' : opened ? 'opened' : sent.length ? 'sent' : mine.some((v) => v.state === 'failed') ? 'failed' : 'none' })
  }
  out.clients.sort((a, b) => (a.name || a.email || a.phone).localeCompare(b.name || b.email || b.phone))
  const m = meta.data()
  out.leftToday = Math.max(0, Math.min(settings.perDay - (Number(day.data()?.count) || 0), settings.perList - (m?.sentDay === dayKey(now) ? Number(m.sentCount) || 0 : 0)))
  return out
}

// ── inviting ────────────────────────────────────────────────────────────────
const cleanMessage = (v: unknown): string => {
  const s = String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (s.length > 240) throw new ClientListError('The message is too long (240 characters).')
  // The email already carries the booking link; any other address could lead anywhere.
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|sn|fr|io|me|ly|link|app|co)\b/i.test(s)) throw new ClientListError('Leave links out of the message: the booking link is added.')
  return s
}
async function whatFor(companyId: string, experienceId: unknown, now: number) {
  const id = String(experienceId ?? '')
  const [x, co] = await Promise.all([/^[A-Za-z0-9_-]{4,128}$/.test(id) ? adminDb().collection('experiences').doc(id).get() : null, adminDb().collection('companies').doc(companyId).get()])
  const e = x?.data()
  if (!bookable(e, companyId, now)) throw new ClientListError('Choose a listing that can be booked now.')
  return { id, e: e!, business: String(co.data()?.name || e!.provider || 'Palmera') }
}
const mailOf = (business: string, id: string, e: Doc, o: { name: string; lang: MailLang; message: string; link?: string; stopUrl: string }) =>
  clientInvite({ business, listing: String(e.title || ''), start: e.scheduleType === 'one_time' && ms(e.eventDate) !== null ? new Date(ms(e.eventDate)!) : null, onWeb: bookingLink(id, e).includes('/events/'), ...o, link: o.link ?? bookingLink(id, e) })

/** The email exactly as a client gets it. Sends nothing. */
export async function previewInvite(a: { companyId: string; experienceId: unknown; lang: unknown; message: unknown; now?: number }) {
  const w = await whatFor(a.companyId, a.experienceId, a.now ?? Date.now())
  return mailOf(w.business, w.id, w.e, { name: '', lang: a.lang === 'en' ? 'en' : 'fr', message: cleanMessage(a.message), stopUrl: `${SITE}/email/stop/-` })
}

export interface QueueResult { queued: number; noEmail: number; stopped: number; already: number }
/** Put the chosen clients in line. Nothing goes out here: sendQueued does it. */
export async function queueInvites(a: { companyId: string; by: string; experienceId: unknown; clientIds: unknown; lang: unknown; message: unknown; consent: unknown; now?: number }): Promise<QueueResult> {
  const now = a.now ?? Date.now(), db = adminDb()
  if (!(await clientInviteSettings()).live) throw new ClientListError('Invites are not open yet.', 403)
  if (a.consent !== true) throw new ClientListError('Confirm that these clients agreed to hear from you.')
  const want = new Set((Array.isArray(a.clientIds) ? a.clientIds : []).map(String))
  if (!want.size) throw new ClientListError('Choose at least one client.')
  if (want.size > SEND_MAX) throw new ClientListError(`${SEND_MAX} clients at a time.`)
  const lang: MailLang = a.lang === 'en' ? 'en' : 'fr', message = cleanMessage(a.message)
  const w = await whatFor(a.companyId, a.experienceId, now)
  const chosen = (await load(a.companyId)).filter((c) => want.has(c.id)), out: QueueResult = { queued: 0, noEmail: 0, stopped: 0, already: 0 }
  const mail = chosen.filter((c) => c.email); out.noEmail = chosen.length - mail.length
  const salt = await db.runTransaction(async (tx) => {
    const d = (await tx.get(LIST(a.companyId))).data()
    if (d?.salt) return String(d.salt)
    const s = randomBytes(24).toString('hex')
    tx.set(LIST(a.companyId), { salt: s }, { merge: true }); return s
  })
  // One invite per person and listing, ever: its id says who and what.
  const rows = mail.map((c) => ({ c, ref: INVITES().doc(sha(`${salt}|${c.id}|${w.id}`).slice(0, 32)) }))
  const campaign = LIST(a.companyId).collection('campaigns').doc()
  for (const part of chunks(rows, 200)) {
    const [stops, had] = await Promise.all([db.getAll(...part.map((r) => STOPS().doc(sha(r.c.email)))), db.getAll(...part.map((r) => r.ref))])
    const b = db.batch(); let n = 0
    part.forEach((r, i) => {
      if (stops[i].exists) { out.stopped++; return }
      const state = had[i].data()?.state
      if ((had[i].exists && state !== 'failed') || (r.c.lastInviteAt ?? 0) > now - AGAIN_AFTER) { out.already++; return }
      b.set(r.ref, { companyId: a.companyId, clientId: r.c.id, emailHash: sha(r.c.email), campaignId: campaign.id, experienceId: w.id, lang, message, state: 'queued', token: randomBytes(24).toString('hex'), createdAt: new Date(now) }); n++; out.queued++
    })
    if (n) await b.commit()
  }
  if (out.queued) await campaign.set({ companyId: a.companyId, by: a.by, experienceId: w.id, title: String(w.e.title || ''), lang, message, consent: true, consentBy: a.by, consentAt: new Date(now), channel: 'email', count: out.queued, createdAt: new Date(now) })
  return out
}

/** Send the next few in line. The page calls again until `left` is 0 or
 *  `held` says why it stopped; whatever is left waits for the next time. */
export async function sendQueued(companyId: string, now = Date.now()): Promise<{ sent: number; failed: number; left: number; held: 'off' | 'limit' | null }> {
  const db = adminDb(), s = await clientInviteSettings(), out = { sent: 0, failed: 0, left: 0, held: null as 'off' | 'limit' | null }
  const line = () => INVITES().where('companyId', '==', companyId).where('state', '==', 'queued').get()
  const waiting = (await line()).docs
  out.left = waiting.length
  if (!s.live) return { ...out, held: 'off' }
  const day = dayKey(now), dayRef = db.collection('client_invite_days').doc(day), listRef = LIST(companyId)
  const cache = new Map<string, Awaited<ReturnType<typeof whatFor>> | null>()
  for (const d of waiting.slice(0, PER_RUN)) {
    const v = d.data()
    if (!cache.has(v.experienceId)) cache.set(v.experienceId, await whatFor(companyId, v.experienceId, now).catch((e) => { if (e instanceof ClientListError) return null; throw e }))
    const w = cache.get(v.experienceId)!
    const cs = await CLIENTS(companyId).doc(v.clientId).get(), c = cs.exists ? stored(cs.id, cs.data()!) : null
    // Taken off the list, unsubscribed, or the listing closed while waiting.
    if (!w || !c?.email || (await STOPS().doc(sha(c.email)).get()).exists) { await d.ref.update({ state: 'dropped' }); out.left--; continue }
    // Counted and claimed together, so two open pages never pass a limit or write twice.
    const claim = await db.runTransaction(async (tx) => {
      const [i, l, t] = [await tx.get(d.ref), await tx.get(listRef), await tx.get(dayRef)]
      if (i.data()?.state !== 'queued') return 'taken'
      const mine = l.data()?.sentDay === day ? Number(l.data()!.sentCount) || 0 : 0, all = Number(t.data()?.count) || 0
      if (mine >= s.perList || all >= s.perDay) return 'limit'
      tx.update(d.ref, { state: 'sending' })
      tx.set(listRef, { sentDay: day, sentCount: mine + 1 }, { merge: true })
      tx.set(dayRef, { count: all + 1 }, { merge: true })
      return 'ok'
    })
    if (claim === 'limit') { out.held = 'limit'; break }
    out.left--
    if (claim === 'taken') continue
    const mail = mailOf(w.business, w.id, w.e, { name: c.name.split(/\s+/)[0] ?? '', lang: v.lang, message: v.message, link: `${SITE}/i/${d.id}`, stopUrl: `${SITE}/email/stop/${v.token}` })
    const log = db.collection('email_log').doc(`client_invite_${d.id}`), row = { event: 'client_invite', to: c.email, party: 'client', companyId, title: String(w.e.title || ''), sentAt: new Date(now) }
    try {
      const { sendEmail } = await import('@/lib/email')
      await sendEmail({ to: c.email, subject: mail.subject, html: mail.html, headers: { 'List-Unsubscribe': `<${SITE}/api/email/stop?t=${v.token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } })
    } catch (e) {
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200), quota = /quota|rate_limit/i.test(reason)
      await d.ref.update({ state: quota ? 'queued' : 'failed' })
      await log.set({ ...row, kind: 'send_failed', reason })
      if (quota) { out.left++; out.held = 'limit'; break }
      out.failed++; continue
    }
    await d.ref.update({ state: 'sent', sentAt: new Date(now) })
    await cs.ref.update({ lastInviteAt: new Date(now) })
    await log.set({ ...row, kind: 'client_invite' })
    out.sent++
  }
  return out
}

/** Where /i/{code} leads. The first visit by a person is noted. */
export async function openInvite(code: string, bot: boolean, now = Date.now()): Promise<string> {
  if (!/^[a-f0-9]{32}$/.test(code)) return SITE
  const ref = INVITES().doc(code), v = (await ref.get()).data()
  if (!v) return SITE
  const e = (await adminDb().collection('experiences').doc(v.experienceId).get()).data()
  if (!bot && !v.openedAt && v.state === 'sent') await ref.update({ openedAt: new Date(now) })
  return e ? bookingLink(v.experienceId, e) : SITE
}
