// Partner intake form (server-only, Admin SDK). Eric, Dec 4: "a short form
// the partner fills in themselves before we build their listings: prices,
// check-in and check-out, cancellation policy, extra guest prices, booking
// WhatsApp, and logo and photos. These are the questions we asked every
// business by hand."
//
// An admin creates a link for one company. The link carries a random token;
// only its SHA-256 is stored, as the id of `partner_intake/{hash}`. The
// collection has no client rule, so nothing reads or writes it except these
// functions. The partner needs no login: the token is the key, and it only
// opens this one form.
import { createHash, randomBytes, randomUUID } from 'crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminBucket, adminDb } from '@/lib/firebase-admin'
import type { CancellationTier } from '@/lib/schema'
import { whatsappNumber } from '@/lib/contact'

export class IntakeError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

export const INTAKE_UNITS = ['person', 'group', 'night', 'hour', 'request'] as const
export type IntakeUnit = typeof INTAKE_UNITS[number]
export const INTAKE_TIERS: CancellationTier[] = ['flexible', 'moderate', 'strict', 'firm', 'week', 'two_weeks', 'month', 'non_refundable']
const MAX_PHOTOS = 30
const MAX_FILE_BYTES = 4 * 1024 * 1024
const LINK_DAYS = 60

export interface IntakeAnswers {
  /** WhatsApp number guests' bookings should reach. */
  whatsapp: string
  offers: { name: string; price: number | null; unit: IntakeUnit }[]
  checkIn: string | null
  checkOut: string | null
  extraGuests: { who: string; price: number | null }[]
  cancellation: CancellationTier | null
  cancellationNote: string
  notes: string
}
export interface IntakeFiles { logo: string | null; photos: string[] }
export interface IntakeView {
  company: string
  status: 'open' | 'submitted'
  lang: 'fr' | 'en'
  answers: IntakeAnswers
  files: IntakeFiles
  submittedAt: string | null
  updatedAt: string | null
}

export const EMPTY_ANSWERS: IntakeAnswers = { whatsapp: '', offers: [], checkIn: null, checkOut: null, extraGuests: [], cancellation: null, cancellationNote: '', notes: '' }

type Doc = FirebaseFirestore.DocumentData
const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const iso = (v: unknown) => { const t = v as { toDate?: () => Date } | null; return t && typeof t.toDate === 'function' ? t.toDate().toISOString() : null }
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max)
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const price = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 0 && n <= 100_000_000 ? n : null
}

/** Whatever the form sends, cleaned into the stored shape. Never throws: a
 *  partner half-way through a form must be able to save what they have. */
export function cleanAnswers(raw: unknown): IntakeAnswers {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const rows = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []) as Record<string, unknown>[]
  const tier = String(r.cancellation ?? '')
  return {
    whatsapp: text(r.whatsapp, 40),
    offers: rows(r.offers, 30).map((o) => ({ name: text(o?.name, 120), price: price(o?.price), unit: (INTAKE_UNITS as readonly string[]).includes(String(o?.unit)) ? o.unit as IntakeUnit : 'person' }))
      .filter((o) => o.name || o.price !== null),
    checkIn: TIME.test(String(r.checkIn)) ? String(r.checkIn) : null,
    checkOut: TIME.test(String(r.checkOut)) ? String(r.checkOut) : null,
    extraGuests: rows(r.extraGuests, 10).map((g) => ({ who: text(g?.who, 80), price: price(g?.price) })).filter((g) => g.who || g.price !== null),
    cancellation: (INTAKE_TIERS as string[]).includes(tier) ? tier as CancellationTier : null,
    cancellationNote: text(r.cancellationNote, 300),
    notes: text(r.notes, 2000),
  }
}

const view = (d: Doc): IntakeView => ({
  company: String(d.companyName || ''), status: d.status === 'submitted' ? 'submitted' : 'open', lang: d.lang === 'en' ? 'en' : 'fr',
  answers: { ...EMPTY_ANSWERS, ...(d.answers ?? {}) },
  files: { logo: d.files?.logo ?? null, photos: Array.isArray(d.files?.photos) ? d.files.photos : [] },
  submittedAt: iso(d.submittedAt), updatedAt: iso(d.updatedAt),
})

// ── admin side ──────────────────────────────────────────────────────────────
/** Create the form link for a company. An earlier link that was never sent in
 *  stops working; one that was submitted keeps its answers on record. */
export async function createIntakeLink(args: { companyId: string; by: string; origin: string; lang?: 'fr' | 'en' }) {
  const db = adminDb()
  const co = await db.collection('companies').doc(args.companyId).get()
  if (!co.exists) throw new IntakeError('that business no longer exists', 404)
  const c = co.data() as Doc
  const earlier = await db.collection('partner_intake').where('companyId', '==', args.companyId).get()
  const batch = db.batch()
  earlier.docs.filter((d) => d.data().status === 'open').forEach((d) => batch.update(d.ref, { status: 'replaced', updatedAt: FieldValue.serverTimestamp() }))
  const token = `pf_${randomBytes(24).toString('base64url')}`
  const expiresAt = new Date(Date.now() + LINK_DAYS * 86400_000)
  batch.set(db.collection('partner_intake').doc(hash(token)), {
    companyId: args.companyId, providerId: String(c.providerId || ''), companyName: String(c.name || ''),
    lang: args.lang === 'en' ? 'en' : 'fr', status: 'open', answers: EMPTY_ANSWERS, files: { logo: null, photos: [] },
    createdBy: args.by, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), expiresAt, submittedAt: null,
  })
  await batch.commit()
  await db.collection('admin_actions').add({ kind: 'intake_link_created', companyId: args.companyId, by: args.by, at: new Date() })
  return { url: `${args.origin}/start/${token}`, expiresAt: expiresAt.toISOString() }
}

/** The newest form for a company, for the admin page and the AI connector. No link is returned: it is shown once, when created. */
export async function intakeForCompany(companyId: string): Promise<(IntakeView & { createdAt: string | null; linkActive: boolean }) | null> {
  const snap = await adminDb().collection('partner_intake').where('companyId', '==', companyId).get()
  const docs = snap.docs.map((d) => d.data()).filter((d) => d.status !== 'replaced')
    .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
  // A submitted form outranks a newer link nobody has filled in yet.
  const d = docs.find((x) => x.status === 'submitted') ?? docs[0]
  if (!d) return null
  const newest = docs[0]
  const exp = newest.expiresAt?.toDate?.() as Date | undefined
  return { ...view(d), createdAt: iso(d.createdAt), linkActive: !!exp && exp.getTime() > Date.now() }
}

// ── partner side (token) ────────────────────────────────────────────────────
async function load(token: string) {
  if (!/^pf_[A-Za-z0-9_-]{20,64}$/.test(token)) throw new IntakeError('This link is not valid.', 404)
  const ref = adminDb().collection('partner_intake').doc(hash(token))
  const snap = await ref.get()
  const d = snap.data()
  if (!snap.exists || !d || d.status === 'replaced') throw new IntakeError('This link is no longer active. Ask Palmera for a new one.', 404)
  const exp = d.expiresAt?.toDate?.() as Date | undefined
  if (exp && exp.getTime() < Date.now()) throw new IntakeError('This link has expired. Ask Palmera for a new one.', 410)
  return { ref, d }
}

export async function readIntake(token: string): Promise<IntakeView> {
  return view((await load(token)).d)
}

export async function saveIntake(token: string, body: { answers?: unknown; lang?: unknown; submit?: unknown; removePhoto?: unknown }): Promise<IntakeView> {
  const { ref, d } = await load(token)
  const answers = body.answers === undefined ? { ...EMPTY_ANSWERS, ...(d.answers ?? {}) } as IntakeAnswers : cleanAnswers(body.answers)
  const files: IntakeFiles = { logo: d.files?.logo ?? null, photos: Array.isArray(d.files?.photos) ? d.files.photos : [] }
  if (typeof body.removePhoto === 'string') {
    if (files.logo === body.removePhoto) files.logo = null
    files.photos = files.photos.filter((u) => u !== body.removePhoto)
  }
  const submit = body.submit === true
  if (submit && !answers.whatsapp && answers.offers.length === 0) throw new IntakeError('Add at least your WhatsApp number or one thing you offer before sending.')
  const patch: Doc = { answers, files, updatedAt: FieldValue.serverTimestamp(), ...(body.lang === 'en' || body.lang === 'fr' ? { lang: body.lang } : {}) }
  if (submit) { patch.status = 'submitted'; patch.submittedAt = FieldValue.serverTimestamp() }
  await ref.update(patch)
  if (submit) await applyToCompany(String(d.companyId), answers, files).catch((e) => console.error('intake apply failed', e))
  return view({ ...d, ...patch, answers, files, status: submit ? 'submitted' : d.status, submittedAt: submit ? { toDate: () => new Date() } : d.submittedAt, updatedAt: { toDate: () => new Date() } })
}

/** What the partner sent fills the gaps on the company: the booking WhatsApp
 *  and logo when the company has none, and the photos join its library.
 *  Nothing a person already set is overwritten. */
async function applyToCompany(companyId: string, answers: IntakeAnswers, files: IntakeFiles) {
  const ref = adminDb().collection('companies').doc(companyId)
  const snap = await ref.get()
  if (!snap.exists) return
  const c = snap.data() as Doc
  const gallery: string[] = Array.isArray(c.gallery) ? c.gallery : []
  const added = files.photos.filter((u) => !gallery.includes(u))
  const patch: Doc = {
    ...(!String(c.whatsapp || '').trim() && answers.whatsapp ? { whatsapp: answers.whatsapp } : {}),
    ...(!c.logo && files.logo ? { logo: files.logo } : {}),
    ...(added.length ? { gallery: [...gallery, ...added].slice(0, 60) } : {}),
  }
  if (Object.keys(patch).length) await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() })
  // The apps read the booking WhatsApp from each listing: pass a new one on.
  if (patch.whatsapp) {
    const exps = await adminDb().collection('experiences').where('companyId', '==', companyId).get()
    const batch = adminDb().batch()
    exps.docs.forEach((e) => batch.update(e.ref, { whatsapp: whatsappNumber(patch.whatsapp) || null }))
    if (!exps.empty) await batch.commit()
  }
}

/** JPEG, PNG or WebP by its first bytes, not by what the upload claims to be. */
function imageType(buf: Buffer): { ext: string; contentType: string } | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', contentType: 'image/jpeg' }
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', contentType: 'image/png' }
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', contentType: 'image/webp' }
  return null
}

export async function addIntakeFile(token: string, kind: 'logo' | 'photo', buf: Buffer): Promise<IntakeView> {
  const { ref, d } = await load(token)
  if (buf.length === 0 || buf.length > MAX_FILE_BYTES) throw new IntakeError('That photo is too large. Try a smaller one.', 413)
  const type = imageType(buf)
  if (!type) throw new IntakeError('Only JPEG, PNG or WebP photos can be added.', 415)
  const photos: string[] = Array.isArray(d.files?.photos) ? d.files.photos : []
  if (kind === 'photo' && photos.length >= MAX_PHOTOS) throw new IntakeError(`You can add up to ${MAX_PHOTOS} photos. Remove one to add another.`)
  const owner = String(d.providerId || 'unassigned').replace(/[^A-Za-z0-9_-]/g, '')
  const url = await storeImage(`partners/${owner}/intake/${Date.now()}_${randomBytes(6).toString('hex')}.${type.ext}`, buf, type.contentType)
  const files: IntakeFiles = kind === 'logo' ? { logo: url, photos } : { logo: d.files?.logo ?? null, photos: [...photos, url] }
  await ref.update({ files, updatedAt: FieldValue.serverTimestamp() })
  return view({ ...d, files })
}

/** Save bytes in Storage and return the same kind of public link the
 *  dashboard's own uploads produce. */
export async function storeImage(path: string, buf: Buffer, contentType: string): Promise<string> {
  const bucket = adminBucket()
  const token = randomUUID()
  await bucket.file(path).save(buf, { resumable: false, contentType, metadata: { cacheControl: 'public, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } } })
  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`
}
