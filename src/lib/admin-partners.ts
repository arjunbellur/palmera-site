// Admin-on-behalf partner setup (server-only, Admin SDK).
//
// The rules let a partner create and edit only their OWN provider and company
// docs, so everything an admin does for someone else goes through here:
// creating a partner who has not signed up yet, adding or duplicating a
// business under an existing partner, and editing the contact person. No rule
// changes — the Admin SDK bypasses them, and the callers (the admin API route
// and the AI connector) do their own authorisation first.
//
// A partner created here gets a real Firebase Auth account straight away, so
// `providers/{uid}` keeps its usual id and nothing needs transferring later.
// It has no password: the partner chooses one through the normal "Forgot
// password" email the first time they sign in.
import { getAuth, type UserRecord } from 'firebase-admin/auth'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { MAIN_CATEGORIES } from '@/lib/categories'
import { whatsappNumber } from '@/lib/contact'
import { isOwnMedia } from '@/lib/media-import'

export class PartnerError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

type Doc = FirebaseFirestore.DocumentData
type Raw = Record<string, unknown>
const clean = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max)
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const ID = /^[A-Za-z0-9_-]{4,128}$/

export const partnerId = (v: unknown, what: string) => {
  const s = clean(v, 128)
  if (!ID.test(s)) throw new PartnerError(`${what} is required`)
  return s
}
const normEmail = (v: unknown) => {
  const e = clean(v, 254).toLowerCase()
  if (e && !EMAIL.test(e)) throw new PartnerError('that email address does not look right')
  if (e && ADMIN_EMAILS.includes(e)) throw new PartnerError('that is a Palmera admin address; use the partner\'s own email')
  return e
}

// ── field pickers ───────────────────────────────────────────────────────────
const PERSON_FIELDS = ['fullName', 'role', 'primaryPhone', 'whatsapp', 'country'] as const
const COMPANY_TEXT: Record<string, number> = {
  name: 120, legalName: 160, businessType: 80, category: 60, city: 60, address: 200,
  phone: 40, whatsapp: 40,
}
/** Stored as `null` when blank (matches what the partner's own form saves). */
const COMPANY_NULLABLE: Record<string, number> = {
  mapsLink: 500, websiteOrSocial: 300, email: 254, instagram: 120, tiktok: 120, description: 400,
}
export const COMPANY_FIELDS = [...Object.keys(COMPANY_TEXT), ...Object.keys(COMPANY_NULLABLE), 'categories']

function pickPerson(input: Raw) {
  const out: Record<string, string> = {}
  for (const f of PERSON_FIELDS) if (f in input) out[f] = clean(input[f], f === 'country' ? 2 : 120)
  if (out.country) out.country = out.country.toUpperCase()
  return out
}

async function configIds() {
  const db = adminDb()
  const [markets, categories] = await db.getAll(db.collection('config').doc('markets'), db.collection('config').doc('categories'))
  const on = (rows: unknown) => ((rows ?? []) as { id: string; enabled?: boolean }[]).filter((r) => r.enabled).map((r) => String(r.id))
  return { cities: on(markets.data()?.cities), categories: on(categories.data()?.categories) }
}

/** Validated company fields. Only the keys present in `input` come back. */
async function pickCompany(input: Raw) {
  const out: Doc = {}
  for (const [f, max] of Object.entries(COMPANY_TEXT)) if (f in input) out[f] = clean(input[f], max)
  for (const [f, max] of Object.entries(COMPANY_NULLABLE)) if (f in input) out[f] = clean(input[f], max) || null
  if ('categories' in input) {
    const valid = MAIN_CATEGORIES.map((m) => m.id as string)
    const given = Array.isArray(input.categories) ? input.categories.map((c) => clean(c, 60)) : []
    const bad = given.filter((c) => !valid.includes(c))
    if (bad.length) throw new PartnerError(`unknown app category: ${bad.join(', ')}. Valid: ${valid.join(', ')}`)
    out.categories = [...new Set(given)]
  }
  if (out.city || out.category) {
    const cfg = await configIds()
    if (out.city) {
      const hit = cfg.cities.find((c) => c.toLowerCase() === String(out.city).toLowerCase())
      if (!hit) throw new PartnerError(`"${out.city}" is not an enabled city. Enabled: ${cfg.cities.join(', ')}`)
      out.city = hit
    }
    if (out.category) {
      const hit = cfg.categories.find((c) => c.toLowerCase() === String(out.category).toLowerCase())
      if (!hit) throw new PartnerError(`"${out.category}" is not an enabled category. Enabled: ${cfg.categories.join(', ')}`)
      out.category = hit
    }
  }
  if ('name' in out) {
    if (!out.name) throw new PartnerError('the business needs a name')
    // The app matches businesses on `nameLower` — keep it in step with `name`.
    out.nameLower = String(out.name).toLowerCase()
  }
  if (out.email && !EMAIL.test(String(out.email))) throw new PartnerError('the business contact email does not look right')
  return out
}

const companyDefaults = (providerId: string) => ({
  providerId,
  name: '', legalName: '', businessType: '', category: '', city: '',
  address: '', mapsLink: null, websiteOrSocial: null, phone: '', whatsapp: '',
  logo: null, heroPhoto: null, gallery: [], operations: null, completeness: {},
  activatedAt: null, active: false,
})

async function userByEmail(email: string): Promise<UserRecord | null> {
  try { return await getAuth().getUserByEmail(email) }
  catch (e) { if ((e as { code?: string }).code === 'auth/user-not-found') return null; throw e }
}

const audit = (kind: string, by: string, extra: Doc) =>
  adminDb().collection('admin_actions').add({ kind, by, at: new Date(), ...extra })

// ── create a partner (person + first business) ──────────────────────────────
export interface CreatePartnerResult {
  saved: boolean
  uid: string | null
  companyId: string | null
  /** The email already had a Palmera login (e.g. an app member) with no partner
   *  profile; that login was reused rather than creating a second one. */
  reusedLogin: boolean
  person: Doc
  company: Doc
}

export async function createPartner(args: { person: Raw; company: Raw; by: string; via: 'admin' | 'ai_connector'; dryRun?: boolean }): Promise<CreatePartnerResult> {
  adminDb()
  const person = pickPerson(args.person)
  if (!person.fullName) throw new PartnerError('the contact person\'s name is required')
  const email = normEmail(args.person.email)
  const company = await pickCompany(args.company)
  if (!company.name) throw new PartnerError('the business needs a name')

  const db = adminDb()
  let existing: UserRecord | null = null
  if (email) {
    existing = await userByEmail(email)
    if (existing && (await db.collection('providers').doc(existing.uid).get()).exists) {
      throw new PartnerError(`${email} already has a partner account. Open that partner and add the business there.`, 409)
    }
  }
  const personDoc = {
    email, fullName: person.fullName, role: person.role ?? '', primaryPhone: person.primaryPhone ?? '',
    whatsapp: person.whatsapp ?? '', country: person.country ?? '', logo: null,
    onboardingStage: 'registered', signoff: null, createdVia: args.via, createdByEmail: args.by,
  }
  if (args.dryRun) return { saved: false, uid: existing?.uid ?? null, companyId: null, reusedLogin: !!existing, person: personDoc, company }

  const user = existing ?? await getAuth().createUser({ ...(email ? { email } : {}), displayName: person.fullName })
  const companyRef = db.collection('companies').doc()
  const batch = db.batch()
  batch.set(db.collection('providers').doc(user.uid), { uid: user.uid, ...personDoc, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
  batch.set(companyRef, { ...companyDefaults(user.uid), ...company, createdVia: args.via, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
  await batch.commit()
  await audit('partner_created', args.by, { targetUid: user.uid, companyId: companyRef.id, companyName: company.name, via: args.via })
  return { saved: true, uid: user.uid, companyId: companyRef.id, reusedLogin: !!existing, person: personDoc, company }
}

/** The partner who signs in with this email, if there is one. */
export async function partnerByEmail(emailRaw: unknown): Promise<{ uid: string; name: string } | null> {
  const db = adminDb()
  const email = normEmail(emailRaw)
  if (!email) return null
  const user = await userByEmail(email)
  if (!user) return null
  const snap = await db.collection('providers').doc(user.uid).get()
  return snap.exists ? { uid: user.uid, name: clean(snap.data()?.fullName, 120) || email } : null
}

// ── add a business under an existing partner ────────────────────────────────
export async function addCompany(args: { providerId: string; company: Raw; by: string; via: 'admin' | 'ai_connector'; dryRun?: boolean }) {
  const db = adminDb()
  const providerId = partnerId(args.providerId, 'providerId')
  if (!(await db.collection('providers').doc(providerId).get()).exists) throw new PartnerError('that partner no longer exists', 404)
  const company = await pickCompany(args.company)
  if (!company.name) throw new PartnerError('the business needs a name')
  if (args.dryRun) return { saved: false, companyId: null as string | null, company }
  const ref = db.collection('companies').doc()
  await ref.set({ ...companyDefaults(providerId), ...company, createdVia: args.via, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
  await audit('company_created', args.by, { targetUid: providerId, companyId: ref.id, companyName: company.name, via: args.via })
  return { saved: true, companyId: ref.id as string | null, company }
}

/** Clone a business with its listings and their options. The copy lands
 *  deactivated and every listing as an unpublished draft: nothing goes live,
 *  and no agreement, activation or booking state carries over. */
export async function duplicateCompany(args: { companyId: string; by: string }) {
  const db = adminDb()
  const companyId = partnerId(args.companyId, 'companyId')
  const src = await db.collection('companies').doc(companyId).get()
  if (!src.exists) throw new PartnerError('that business no longer exists', 404)
  const c = src.data() as Doc
  const name = `${c.name || 'Untitled'} (copy)`
  const copy = db.collection('companies').doc()
  await copy.set({ ...c, name, nameLower: name.toLowerCase(), activatedAt: null, active: false, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
  const exps = await db.collection('experiences').where('companyId', '==', companyId).get()
  for (const e of exps.docs) {
    const ref = db.collection('experiences').doc()
    await ref.set({ ...e.data(), companyId: copy.id, provider: name, status: 'draft', active: false, tag: null, rating: 0, reviews: 0, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
    const opts = await e.ref.collection('options').get()
    if (!opts.empty) {
      const batch = db.batch()
      opts.docs.forEach((o) => batch.set(ref.collection('options').doc(), o.data()))
      await batch.commit()
    }
  }
  await audit('company_duplicated', args.by, { companyId: copy.id, fromCompanyId: companyId, targetUid: c.providerId ?? null })
  return { companyId: copy.id, listings: exps.size }
}

// ── edit a business profile (used by the AI connector) ──────────────────────
export async function updateCompanyProfile(args: { companyId: string; patch: Raw; by: string; dryRun?: boolean }) {
  const db = adminDb()
  const companyId = partnerId(args.companyId, 'companyId')
  const ref = db.collection('companies').doc(companyId)
  const snap = await ref.get()
  if (!snap.exists) throw new PartnerError('that business no longer exists', 404)
  const patch = await pickCompany(args.patch)
  const changed = Object.keys(patch).filter((k) => k !== 'nameLower')
  if (changed.length === 0) throw new PartnerError('nothing to change: send at least one business field')
  if (args.dryRun) return { saved: false, changed, patch }
  await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() })
  // Listings carry the business name and its booking WhatsApp (the apps read
  // both from the listing); keep them in step.
  const renamed = patch.name && patch.name !== snap.data()?.name
  const newNumber = 'whatsapp' in patch && (patch.whatsapp || '') !== (snap.data()?.whatsapp || '')
  if (renamed || newNumber) {
    const exps = await db.collection('experiences').where('companyId', '==', companyId).get()
    const batch = db.batch()
    exps.docs.forEach((e) => batch.update(e.ref, { ...(renamed ? { provider: patch.name } : {}), ...(newNumber ? { whatsapp: whatsappNumber(patch.whatsapp) || null } : {}) }))
    if (!exps.empty) await batch.commit()
  }
  await audit('company_updated', args.by, { companyId, changed })
  return { saved: true, changed, patch }
}

// ── business photos: logo, cover, gallery ───────────────────────────────────
// A partner uploads these from their own Business Profile. This is the same
// three fields set on their behalf. Every link must already be in Palmera's
// storage (the callers copy or upload first), so the app never hot-links.
export const COMPANY_GALLERY_MAX = 12
export async function setCompanyMedia(args: { companyId: string; logo?: string | null; heroPhoto?: string | null; gallery?: string[]; by: string; dryRun?: boolean }) {
  const companyId = partnerId(args.companyId, 'companyId')
  const ref = adminDb().collection('companies').doc(companyId)
  const snap = await ref.get()
  if (!snap.exists) throw new PartnerError('that business no longer exists', 404)
  const own = (u: string) => { if (!isOwnMedia(u)) throw new PartnerError('a photo link is not in Palmera\'s storage'); return u }
  const patch: Record<string, unknown> = {}
  if (args.logo !== undefined) patch.logo = args.logo ? own(args.logo) : null
  if (args.heroPhoto !== undefined) patch.heroPhoto = args.heroPhoto ? own(args.heroPhoto) : null
  if (args.gallery !== undefined) patch.gallery = [...new Set(args.gallery.map(own))].slice(0, COMPANY_GALLERY_MAX)
  const changed = Object.keys(patch)
  if (changed.length === 0) throw new PartnerError('nothing to change: send a logo, a cover photo or gallery photos')
  const d = snap.data() ?? {}
  const after = { logo: d.logo ?? null, heroPhoto: d.heroPhoto ?? null, gallery: Array.isArray(d.gallery) ? d.gallery : [], ...patch } as { logo: string | null; heroPhoto: string | null; gallery: string[] }
  if (args.dryRun) return { saved: false, changed, ...after }
  await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() })
  await audit('company_media', args.by, { companyId, changed })
  return { saved: true, changed, ...after }
}
/** Who owns the business: uploads are filed under that partner's folder. */
export async function companyOwner(companyIdRaw: string): Promise<string> {
  const snap = await adminDb().collection('companies').doc(partnerId(companyIdRaw, 'companyId')).get()
  if (!snap.exists) throw new PartnerError('that business no longer exists', 404)
  return String(snap.data()?.providerId || '')
}

// ── delete a listing ────────────────────────────────────────────────────────
// Only what members cannot see and nobody has booked. A live listing is
// unpublished first; a listing with bookings stays, because each booking
// points at it (unpublish it instead).
export async function deleteListing(args: { listingId: string; by: string; dryRun?: boolean }) {
  const db = adminDb()
  const id = partnerId(args.listingId, 'listingId')
  const ref = db.collection('experiences').doc(id)
  const snap = await ref.get()
  if (!snap.exists) throw new PartnerError('that listing no longer exists', 404)
  const e = snap.data() ?? {}
  const title = String(e.title || 'Untitled')
  if (e.status === 'published' || e.active === true) throw new PartnerError(`"${title}" is live. Unpublish it first, then delete it.`)
  const booked = await db.collection('bookings').where('experienceId', '==', id).limit(1).get()
  if (!booked.empty) throw new PartnerError(`"${title}" has bookings, so it cannot be deleted. It is unpublished, so members no longer see it.`)
  if (args.dryRun) return { deleted: false, listingId: id, title }
  const opts = await ref.collection('options').get()
  const batch = db.batch()
  opts.docs.forEach((o) => batch.delete(o.ref))
  batch.delete(ref)
  await batch.commit()
  await audit('listing_deleted', args.by, { listingId: id, title, companyId: e.companyId ?? null, status: e.status ?? null })
  return { deleted: true, listingId: id, title }
}

// ── delete a business ───────────────────────────────────────────────────────
// Stricter than the dashboard's own button: nothing live, and nothing that
// was ever booked or billed, because those records point at the business.
export async function deleteCompany(args: { companyId: string; by: string; dryRun?: boolean; /** Must match, so the wrong id is never deleted. */ name?: string }) {
  const db = adminDb()
  const id = partnerId(args.companyId, 'companyId')
  const ref = db.collection('companies').doc(id)
  const snap = await ref.get()
  if (!snap.exists) throw new PartnerError('that business no longer exists', 404)
  const name = String(snap.data()?.name || 'Unnamed business')
  const [exps, booked, billed] = await Promise.all([
    db.collection('experiences').where('companyId', '==', id).get(),
    db.collection('bookings').where('companyId', '==', id).limit(1).get(),
    db.collection('bills').where('companyId', '==', id).limit(1).get(),
  ])
  const live = exps.docs.filter((d) => d.data().status === 'published' || d.data().active === true)
  if (live.length) throw new PartnerError(`"${name}" has ${live.length} live listing(s). Unpublish them first. Nothing was deleted.`)
  if (!booked.empty || !billed.empty) throw new PartnerError(`"${name}" has ${booked.empty ? 'bills' : 'bookings'}, so it cannot be deleted. With its listings unpublished, members no longer see it.`)
  const listings = exps.docs.map((d) => String(d.data().title || 'Untitled'))
  if (args.dryRun) return { deleted: false, name, listings }
  if (args.name !== undefined && args.name.trim() !== name.trim()) throw new PartnerError(`The name does not match: this business is "${name}". Nothing was deleted.`)
  const under = await Promise.all([ref.collection('private').get(), ...exps.docs.map((d) => d.ref.collection('options').get())])
  const refs = [...under.flatMap((s) => s.docs.map((d) => d.ref)), ...exps.docs.map((d) => d.ref), ref]
  // The business itself goes last, so a failure half way can be run again.
  for (let i = 0; i < refs.length; i += 400) { const batch = db.batch(); refs.slice(i, i + 400).forEach((r) => batch.delete(r)); await batch.commit() }
  await audit('company_deleted', args.by, { companyId: id, name, providerId: snap.data()?.providerId ?? null, listings: exps.docs.map((d) => ({ id: d.id, title: d.data().title ?? null })) })
  return { deleted: true, name, listings }
}

// ── edit the contact person, including their login email ────────────────────
export async function updatePerson(args: { uid: string; patch: Raw; by: string }) {
  const db = adminDb()
  const uid = partnerId(args.uid, 'uid')
  const ref = db.collection('providers').doc(uid)
  const snap = await ref.get()
  if (!snap.exists) throw new PartnerError('that partner no longer exists', 404)
  const patch: Doc = pickPerson(args.patch)
  if ('fullName' in patch && !patch.fullName) throw new PartnerError('the contact person\'s name cannot be empty')

  let emailChanged = false
  if ('email' in args.patch) {
    const email = normEmail(args.patch.email)
    const current = clean(snap.data()?.email, 254).toLowerCase()
    if (!email && current) throw new PartnerError('a login email cannot be removed, only changed')
    if (email && email !== current) {
      const other = await userByEmail(email)
      if (other && other.uid !== uid) throw new PartnerError(`${email} already belongs to another Palmera account`, 409)
      // A new address is unproven until its owner opens a link sent to it.
      await getAuth().updateUser(uid, { email, emailVerified: false })
      patch.email = email
      emailChanged = true
    }
  }
  // The partner's own switch (Settings › Notifications), set on their behalf.
  if (typeof args.patch.whatsappAlerts === 'boolean') patch['notificationPrefs.whatsapp'] = args.patch.whatsappAlerts
  if (Object.keys(patch).length === 0) return { saved: false, emailChanged: false }
  await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() })
  if (patch.fullName) await getAuth().updateUser(uid, { displayName: patch.fullName }).catch(() => {})
  await audit('partner_updated', args.by, { targetUid: uid, changed: Object.keys(patch) })
  return { saved: true, emailChanged }
}

// ── what the admin needs to know about a partner's login ────────────────────
export async function loginStatus(uidRaw: string) {
  adminDb()
  const uid = partnerId(uidRaw, 'uid')
  try {
    const u = await getAuth().getUser(uid)
    return {
      exists: true, email: u.email ?? null, emailVerified: u.emailVerified, disabled: u.disabled,
      hasPassword: u.providerData.some((p) => p.providerId === 'password'),
      lastSignIn: u.metadata.lastSignInTime ?? null,
    }
  } catch (e) {
    if ((e as { code?: string }).code === 'auth/user-not-found') return { exists: false, email: null, emailVerified: false, disabled: false, hasPassword: false, lastSignIn: null }
    throw e
  }
}
