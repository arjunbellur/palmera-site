import { canCloseByHand } from './payments'
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  serverTimestamp, deleteField, arrayRemove,
  query,
  where,
  orderBy,
  onSnapshot,
  getCountFromServer,
  writeBatch,
} from 'firebase/firestore'
import { db } from './firebase'
import { planOptionWrites, optionHasPrice } from './listing-options'
import { whatsappNumber } from './contact'
import { arrayUnion, increment, Timestamp } from 'firebase/firestore'
import { notifyDashboard } from './notify-client'
import { logActivity } from './activity-client'
import { snapBooking, snapBusiness, snapListing, snapTeam, tracksBusiness, tracksListing, type Snapshot } from './activity'
import {
  COLLECTIONS, SUB, CONFIG_DOCS, type FeaturedConfig,
  type Provider, type ProviderPrivateAdmin,
  type Company, type CompanyPrivateAdmin,
  type Experience, type Option, type OptionGroup,
  type Booking, type LedgerEntry, type Payout, type CompanyPayoutProfile,
  type AppProfile, type AppDoc,
  type Supplier, type SupplyProduct, type SupplyOrder, type StaffMember,
  type CompanyBilling, type SupplierLedgerEntry, type EventOrder,
} from './schema'

// ── Countersignature ─────────────────────────────────────────────
// Palmera's manual approval of a partner's signed agreement. Stored in its own
// collection (not on the partner doc) so it can be admin-write / owner-read
// without loosening the partner document's own rules. Admin-only write is
// enforced by firestore.rules.
export interface Countersignature {
  status: 'executed'
  agreementVersion: string
  signatoryEntity: string
  signatoryName: string
  signatoryTitle: string
  executedByEmail: string
  executedAt: string
}

// Palmera's fixed countersignatory (representative name + title), set once
// through the admin UI. Admin read/write only (firestore.rules). Partners never
// read this — the executed name/title is snapshotted onto each countersignature.
export interface Countersignatory {
  name: string
  title: string
  updatedByEmail?: string
  updatedAt?: string
}

export const getCountersignatory = async (): Promise<Countersignatory | null> => {
  try {
    const snap = await getDoc(doc(db, 'config', 'countersignatory'))
    return snap.exists() ? (snap.data() as Countersignatory) : null
  } catch {
    return null
  }
}

export const setCountersignatory = async (data: Countersignatory) => {
  await setDoc(doc(db, 'config', 'countersignatory'), data)
}

export const getCountersignature = async (uid: string): Promise<Countersignature | null> => {
  // Degrade gracefully: a missing countersignature — or rules not yet deployed —
  // means "not countersigned", it must never crash the page that reads it.
  try {
    const snap = await getDoc(doc(db, 'countersignatures', uid))
    return snap.exists() ? (snap.data() as Countersignature) : null
  } catch {
    return null
  }
}

export const setCountersignature = async (uid: string, data: Countersignature) => {
  await setDoc(doc(db, 'countersignatures', uid), data)
}


// ═══════════════════════════════════════════════════════════════════════════
// SCHEMA v3.2 DATA LAYER — providers / companies / experiences / options.
// Added alongside the legacy partners/listings API above; the consumer pages
// migrate onto these phase by phase, after which the legacy fns are removed.
// ═══════════════════════════════════════════════════════════════════════════

// ── Providers ──────────────────────────────────────────────────────────────
export const getProvider = async (uid: string): Promise<Provider | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.providers, uid))
  return snap.exists() ? (snap.data() as Provider) : null
}

export const createProvider = async (uid: string, email: string) => {
  await setDoc(doc(db, COLLECTIONS.providers, uid), {
    uid,
    email,
    fullName: '',
    role: '',
    primaryPhone: '',
    whatsapp: '',
    country: '',
    logo: null,
    onboardingStage: 'registered',
    signoff: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
}

export const updateProvider = async (uid: string, data: Partial<Provider>) => {
  await updateDoc(doc(db, COLLECTIONS.providers, uid), { ...data, updatedAt: serverTimestamp() })
}

/** providers/{uid}/private/admin — provider may read (own status). */
export const getProviderAdmin = async (uid: string): Promise<ProviderPrivateAdmin | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.providers, uid, SUB.privateAdmin.col, SUB.privateAdmin.doc))
  return snap.exists() ? (snap.data() as ProviderPrivateAdmin) : null
}

// ── Companies ──────────────────────────────────────────────────────────────
export const getCompanies = async (providerId: string): Promise<Company[]> => {
  const q = query(collection(db, COLLECTIONS.companies), where('providerId', '==', providerId))
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ ...(d.data() as Company), id: d.id }))
}

export const getCompany = async (companyId: string): Promise<Company | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.companies, companyId))
  return snap.exists() ? ({ ...(snap.data() as Company), id: snap.id }) : null
}

export const createCompany = async (providerId: string, data: Partial<Company>) => {
  return addDoc(collection(db, COLLECTIONS.companies), {
    providerId,
    name: '', legalName: '', businessType: '', category: '', city: '',
    address: '', mapsLink: null, websiteOrSocial: null, phone: '', whatsapp: '',
    logo: null, heroPhoto: null, gallery: [], operations: null, completeness: {},
    activatedAt: null, active: false,
    ...data,
    // The app matches businesses on `nameLower` (publicCompanies + its own
    // queries, 1.55) — derive it from whatever name is being written.
    ...(typeof data.name === 'string' ? { nameLower: data.name.trim().toLowerCase() } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
}

export const updateCompany = async (companyId: string, data: Partial<Company>) => {
  const before = tracksBusiness(data) ? await getCompany(companyId).catch(() => null) : null
  await updateDoc(doc(db, COLLECTIONS.companies, companyId), {
    ...data,
    ...(typeof data.name === 'string' ? { nameLower: data.name.trim().toLowerCase() } : {}),
    updatedAt: serverTimestamp(),
  })
  if (before) logActivity({ kind: 'business', companyId, targetId: companyId, before: snapBusiness({ ...before }) })
}

/** Copy a company's booking WhatsApp onto each of its listings (the apps read
 *  it from the listing). Call after the company's number changes. */
export const syncListingWhatsapp = async (companyId: string, listings: { id?: string }[], whatsapp: string | null | undefined) => {
  const value = whatsappNumber(whatsapp) || null
  await Promise.all(listings.filter((e) => e.id).map((e) => updateDoc(doc(db, COLLECTIONS.experiences, e.id!), { whatsapp: value })))
  return value
}


/** companies/{companyId}/private/admin — provider may read (own rate). */
export const getCompanyAdmin = async (companyId: string): Promise<CompanyPrivateAdmin | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.companies, companyId, SUB.privateAdmin.col, SUB.privateAdmin.doc))
  return snap.exists() ? (snap.data() as CompanyPrivateAdmin) : null
}

// ── Experiences (top-level, shared with the app) ────────────────────────────
// Queries anchor on providerId so they satisfy the read rule (which authorizes
// by providerId); companyId is an additional filter (needs a providerId+companyId
// composite index). Fetch-all-then-filter is fine at partner scale.
export const getExperience = async (id: string): Promise<Experience | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.experiences, id))
  return snap.exists() ? ({ ...(snap.data() as Experience), id: snap.id }) : null
}

export const getExperiencesByProvider = async (providerId: string): Promise<Experience[]> => {
  const q = query(collection(db, COLLECTIONS.experiences), where('providerId', '==', providerId))
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ ...(d.data() as Experience), id: d.id }))
}

// Both filters go to the server (two equalities need no composite index): a
// team member may only read their own business's listings, so the query has
// to name the business for the rules to allow it.
export const getExperiencesByCompany = async (providerId: string, companyId: string): Promise<Experience[]> => {
  const q = query(collection(db, COLLECTIONS.experiences), where('providerId', '==', providerId), where('companyId', '==', companyId))
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ ...(d.data() as Experience), id: d.id }))
}

/**
 * Onboarding ends at the first live listing. The onboarding editor records
 * that itself, but a listing can also go live from the admin tools or the AI
 * connector, which never touch the provider. So the two dashboard guards call
 * this: a partner with a live listing is marked complete on the spot.
 */
export const ensureGraduated = async (uid: string, p: Provider | null): Promise<Provider | null> => {
  if (!p || p.onboardingStage === 'complete') return p
  try {
    const live = (await getExperiencesByProvider(uid)).some((e) => e.status === 'published')
    if (!live) return p
    await updateProvider(uid, { onboardingStage: 'complete' })
    return { ...p, onboardingStage: 'complete' }
  } catch { return p }
}

export const addExperience = async (data: Partial<Experience>) => {
  // status/active are DEFAULTS, not overrides — a partner may publish straight
  // from the editor. `active` always mirrors `status` (the rules enforce it).
  const status = data.status ?? 'draft'
  // Never store an `id` field: a copy that kept its source's id made Edit
  // open (and save over) the other listing.
  const { id: _id, ...clean } = data
  return addDoc(collection(db, COLLECTIONS.experiences), {
    ...clean,
    status,
    active: status === 'published',
    rating: 0,
    reviews: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
}

/** The listing as the activity log compares it, taken before a save. */
const listingBefore = async (id: string): Promise<{ companyId: string; snap: Snapshot } | null> => {
  try {
    const [e, options] = await Promise.all([getExperience(id), getOptions(id)])
    return e ? { companyId: e.companyId, snap: snapListing({ ...e }, options.map((o) => ({ ...o }))) } : null
  } catch { return null }
}
const logListing = (id: string, was: Awaited<ReturnType<typeof listingBefore>>) => { if (was) logActivity({ kind: 'listing', companyId: was.companyId, targetId: id, before: was.snap }) }

export const updateExperience = async (id: string, data: Partial<Experience>) => {
  const was = tracksListing(data) ? await listingBefore(id) : null
  await updateDoc(doc(db, COLLECTIONS.experiences, id), { ...data, id, updatedAt: serverTimestamp() })
  logListing(id, was)
}

/** Owner-side delete: the experience plus every option under it. */
export const deleteExperience = async (id: string) => {
  const was = await listingBefore(id)
  const opts = await getDocs(collection(db, COLLECTIONS.experiences, id, SUB.options))
  await Promise.all(opts.docs.map((o) => deleteDoc(o.ref)))
  await deleteDoc(doc(db, COLLECTIONS.experiences, id))
  logListing(id, was)
}

// ── Options (subcollection of an experience) ────────────────────────────────
/** Admin: the demo listings, whose bookings count nowhere (Dec 21 #61). */
export const getDemoListingIds = async (): Promise<Set<string>> =>
  new Set((await getDocs(query(collection(db, COLLECTIONS.experiences), where('demo', '==', true)))).docs.map((d) => d.id))

/** A business's live listings: readable by anyone on its team, door staff included. */
export const getPublishedExperiencesByCompany = async (companyId: string): Promise<Experience[]> => {
  const snap = await getDocs(query(collection(db, COLLECTIONS.experiences), where('companyId', '==', companyId), where('status', '==', 'published')))
  return snap.docs.map((d) => ({ ...(d.data() as Experience), id: d.id }))
}

export const getOptions = async (experienceId: string): Promise<Option[]> => {
  const snap = await getDocs(collection(db, COLLECTIONS.experiences, experienceId, SUB.options))
  return snap.docs.map((d) => ({ ...(d.data() as Option), id: d.id }))
}

export const addOption = async (experienceId: string, data: Partial<Option>) => {
  return addDoc(collection(db, COLLECTIONS.experiences, experienceId, SUB.options), data)
}

export const updateOption = async (experienceId: string, optionId: string, data: Partial<Option>) => {
  await updateDoc(doc(db, COLLECTIONS.experiences, experienceId, SUB.options, optionId), data)
}

export const deleteOption = async (experienceId: string, optionId: string) => {
  await deleteDoc(doc(db, COLLECTIONS.experiences, experienceId, SUB.options, optionId))
}


/**
 * LIVE full-collection listeners for the admin directory — every provider/
 * company change lands without a Refresh button. Same read shape (and doc
 * mapping) as the getters above; no where/orderBy, so no index needed.
 * Returns the unsubscribe function.
 */
export const subscribeAllProviders = (cb: (ps: Provider[]) => void): (() => void) =>
  onSnapshot(collection(db, COLLECTIONS.providers),
    (snap) => cb(snap.docs.map((d) => ({ ...(d.data() as Provider), uid: d.id }))),
    (e) => { console.error('subscribeAllProviders failed:', e); cb([]) },
  )

export const subscribeAllCompanies = (cb: (cs: Company[]) => void): (() => void) =>
  onSnapshot(collection(db, COLLECTIONS.companies),
    (snap) => cb(snap.docs.map((d) => ({ ...(d.data() as Company), id: d.id }))),
    (e) => { console.error('subscribeAllCompanies failed:', e); cb([]) },
  )

// ── Admin analytics reads ─────────────────────────────────────────────────
// The /admin hub reads the APP's collections (Samson's side: profiles,
// moments, points…) purely for display. All snake_case fields, all readable
// under the app's existing signedIn() rules — NO rules change involved, and
// nothing here ever writes. Full-collection reads at current scale (<200
// docs); revisit with server aggregation if a collection passes ~2k docs.

const readAll = async <T extends { id?: string }>(name: string): Promise<T[]> => {
  try {
    const snap = await getDocs(collection(db, name))
    return snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as T[]
  } catch (e) {
    console.error(`readAll(${name}) failed:`, e)
    return []
  }
}

export const getAppProfiles = () => readAll<AppProfile>('profiles')
export const getAppMoments = () => readAll<AppDoc>('moments')
export const getAppMomentComments = () => readAll<AppDoc>('moment_comments')
export const getAppFriends = () => readAll<AppDoc>('friends')
export const getAppFavorites = () => readAll<AppDoc>('favorites')
export const getAppReviews = () => readAll<AppDoc>('reviews')
export const getAppPointsLedger = () => readAll<AppDoc>('points_ledger')
export const getAppChatMessages = () => readAll<AppDoc>('chat_messages')

/** Every ledger row and payout, for Palmera's Money page. Throws when it
 *  cannot be read: an empty answer would say that nobody was ever paid. */
export const getPayoutRecords = async (): Promise<{ ledger: LedgerEntry[]; payouts: Payout[] }> => {
  const [l, p] = await Promise.all([getDocs(collection(db, COLLECTIONS.ledger)), getDocs(collection(db, COLLECTIONS.payouts))])
  return { ledger: l.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as LedgerEntry[], payouts: p.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as Payout[] }
}

/** LIVE app-user roster for the admin Pulse — a signup appears the moment
 *  the app writes the profile. */
export const subscribeAppProfiles = (cb: (ps: AppProfile[]) => void): (() => void) =>
  onSnapshot(collection(db, 'profiles'),
    (snap) => cb(snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as AppProfile[]),
    (e) => { console.error('subscribeAppProfiles failed:', e); cb([]) },
  )

/** Every booking across all partners (admin read rule). Consumers filter
 *  malformed legacy docs through isRealBooking() from lib/analytics. */
export const getAllBookingsAdmin = async (): Promise<Booking[]> => {
  try {
    const snap = await getDocs(collection(db, COLLECTIONS.bookings))
    return snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as Booking[]
  } catch (e) {
    console.error('getAllBookingsAdmin failed:', e)
    return []
  }
}

/** Bookings created in the last `days` (default 90) — every Overview tile
 *  derives from ≤8-week windows, so a lifetime listener was pure waste that
 *  grew with the platform. Pass Infinity for the full collection. */
export const subscribeAllBookings = (cb: (bs: Booking[]) => void, days = 90): (() => void) => {
  const q = Number.isFinite(days)
    ? query(collection(db, COLLECTIONS.bookings), where('createdAt', '>=', new Date(Date.now() - days * 86400_000)))
    : collection(db, COLLECTIONS.bookings)
  return onSnapshot(q,
    (snap) => cb(snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as Booking[]),
    (e) => { console.error('subscribeAllBookings failed:', e); cb([]) },
  )
}

/** Admin only: every booking whose refund may not have reached the guest —
 *  flagged for review, refused by the processor, or still in progress. No
 *  date window (an old one is the worst kind); `refundDue` in refunds.ts
 *  decides which of them are actually owed. Three small listeners, merged. */
export const subscribeRefundCandidates = (cb: (bs: Booking[]) => void): (() => void) => {
  const col = collection(db, COLLECTIONS.bookings)
  const parts: Booking[][] = [[], [], []]
  const emit = () => {
    const byId = new Map<string, Booking>()
    for (const part of parts) for (const b of part) if (b.id) byId.set(b.id, b)
    cb([...byId.values()])
  }
  const unsubs = [
    query(col, where('refundNeedsReview', '==', true)),
    query(col, where('payment.refundState', '==', 'manual_review')),
    query(col, where('payment.refundState', '==', 'processing')),
  ].map((q, i) => onSnapshot(q,
    (snap) => { parts[i] = snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as Booking[]; emit() },
    (e) => { console.error('subscribeRefundCandidates failed:', e) },
  ))
  return () => unsubs.forEach((u) => u())
}

/** Server-side count — 1 read per 1,000 docs instead of one per doc. */
export const countDocs = async (name: string): Promise<number> =>
  (await getCountFromServer(collection(db, name))).data().count

/** All countersigned provider uids in ONE query (was one getDoc per provider). */
export const getCountersignedUids = async (): Promise<Set<string>> => {
  const snap = await getDocs(collection(db, 'countersignatures'))
  return new Set(snap.docs.map((d) => d.id))
}

export const getAllCompanies = async (): Promise<Company[]> => {
  const snap = await getDocs(collection(db, COLLECTIONS.companies))
  return snap.docs.map((d) => ({ ...(d.data() as Company), id: d.id }))
}

export const getAllExperiencesAdmin = async (): Promise<Experience[]> => {
  const snap = await getDocs(collection(db, COLLECTIONS.experiences))
  return snap.docs.map((d) => ({ ...(d.data() as Experience), id: d.id }))
}

// ── config/featured — the "Featured tonight" hero per market ──────────────
// ⚠ Shared contract with the app (SYNC-STATUS 2026-09-03): the app reads this
// doc to pick its Discover hero and falls back to its own derived pick.
// Uncached on purpose — the admin panel must always show the live value.
export const getFeaturedConfig = async (): Promise<FeaturedConfig | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.config, CONFIG_DOCS.featured))
  return snap.exists() ? (snap.data() as FeaturedConfig) : null
}
export const setFeaturedCity = async (cityId: string, experienceId: string | null, adminEmail: string) => {
  const snap = await getDoc(doc(db, COLLECTIONS.config, CONFIG_DOCS.featured))
  const byCity = { ...((snap.data() as FeaturedConfig | undefined)?.byCity || {}) }
  if (experienceId) byCity[cityId] = { experienceId }
  else delete byCity[cityId]
  await setDoc(doc(db, COLLECTIONS.config, CONFIG_DOCS.featured),
    { byCity, updatedAt: serverTimestamp(), updatedByEmail: adminEmail })
}

/** All experiences under one company — admin use (bypasses the providerId-anchored query). */
export const getExperiencesByCompanyIdAdmin = async (companyId: string): Promise<Experience[]> => {
  const q = query(collection(db, COLLECTIONS.experiences), where('companyId', '==', companyId))
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ ...(d.data() as Experience), id: d.id }))
}

/** Admin-only: activation + commission window for one company. */
export const activateCompany = async (companyId: string, commissionRate: number) => {
  await updateDoc(doc(db, COLLECTIONS.companies, companyId), { activatedAt: serverTimestamp(), active: true, updatedAt: serverTimestamp() })
  await setDoc(doc(db, COLLECTIONS.companies, companyId, SUB.privateAdmin.col, SUB.privateAdmin.doc),
    { commissionRate, payoutMethod: null, payoutConfig: null, payoutVerification: null } satisfies CompanyPrivateAdmin, { merge: true })
}

export const updateCompanyAdminFields = async (companyId: string, data: Partial<CompanyPrivateAdmin>) => {
  await setDoc(doc(db, COLLECTIONS.companies, companyId, SUB.privateAdmin.col, SUB.privateAdmin.doc), data, { merge: true })
}

/** Admin: one listing's own commission; null = the business's rate again. */
export const setExperienceRate = async (companyId: string, experienceId: string, rate: number | null) => {
  await setDoc(doc(db, COLLECTIONS.companies, companyId, SUB.privateAdmin.col, SUB.privateAdmin.doc), { experienceRates: { [experienceId]: rate === null ? deleteField() : rate } }, { merge: true })
}

/** Admin: recommend two businesses to each other's guests (or stop). */
export const linkCompanies = async (a: string, b: string, on: boolean) => {
  const batch = writeBatch(db)
  for (const [x, y] of [[a, b], [b, a]]) batch.update(doc(db, COLLECTIONS.companies, x), { linkedCompanyIds: on ? arrayUnion(y) : arrayRemove(y), updatedAt: serverTimestamp() })
  await batch.commit()
}

export const setProviderStatus = async (uid: string, status: ProviderPrivateAdmin['status']) => {
  await setDoc(doc(db, COLLECTIONS.providers, uid, SUB.privateAdmin.col, SUB.privateAdmin.doc), { status }, { merge: true })
}

/** Admin-only: publish/unpublish an experience and set its curation tag. */
export const setExperienceStatus = async (id: string, status: Experience['status']) => {
  const was = await listingBefore(id)
  await updateDoc(doc(db, COLLECTIONS.experiences, id), { status, active: status === 'published', updatedAt: serverTimestamp() })
  logListing(id, was)
}

/** "Coming soon" from a listing card (Eric, Dec 4): the listing goes out with
 *  the label and booking off. Turning it off leaves the listing published. */
export const setExperienceComingSoon = async (id: string, on: boolean) => {
  const was = await listingBefore(id)
  await updateDoc(doc(db, COLLECTIONS.experiences, id), { comingSoon: on, ...(on ? { status: 'published', active: true } : {}), updatedAt: serverTimestamp() })
  logListing(id, was)
}

export const setExperienceTag = async (id: string, tag: string | null) => {
  await updateDoc(doc(db, COLLECTIONS.experiences, id), { tag, updatedAt: serverTimestamp() })
}

/** Admin-only: delete a company and everything under it (experiences, options,
 * and the ENTIRE private subcollection — admin + payout + any future docs).
 * Provider doc is untouched — a provider may own other companies. */
export const deleteCompanyCascade = async (companyId: string) => {
  const exps = await getExperiencesByCompanyIdAdmin(companyId)
  await Promise.all(exps.map(async (e) => {
    const opts = await getDocs(collection(db, COLLECTIONS.experiences, e.id!, SUB.options))
    await Promise.all(opts.docs.map((o) => deleteDoc(o.ref)))
    await deleteDoc(doc(db, COLLECTIONS.experiences, e.id!))
  }))
  const priv = await getDocs(collection(db, COLLECTIONS.companies, companyId, SUB.privateAdmin.col))
  await Promise.all(priv.docs.map((d) => deleteDoc(d.ref)))
  await deleteDoc(doc(db, COLLECTIONS.companies, companyId))
}

/**
 * Admin-only: delete the ENTIRE partner account's Firestore footprint —
 * every company (full cascade), the countersignature, the provider's private
 * subcollection, and the provider doc itself.
 *
 * What this CANNOT do from the browser: remove the Firebase Auth login or
 * Storage uploads. The login survives; on next sign-in the self-heal creates
 * a fresh provider doc, so the account restarts onboarding from zero.
 */
export const deleteProviderAccountCascade = async (uid: string) => {
  const companies = await getCompanies(uid)
  for (const c of companies) await deleteCompanyCascade(c.id!)
  await deleteDoc(doc(db, 'countersignatures', uid)).catch(() => {})
  const priv = await getDocs(collection(db, COLLECTIONS.providers, uid, SUB.privateAdmin.col))
  await Promise.all(priv.docs.map((d) => deleteDoc(d.ref)))
  await deleteDoc(doc(db, COLLECTIONS.providers, uid))
}

// ══════════════════════════════════════════════════════════════════════════
// v3.3 — reservations & money (READ-ONLY from the dashboard).
// All queries are providerId-anchored so they pass the read rules, and degrade
// to [] on error (rules not yet deployed / empty) so a page never crashes.
// ══════════════════════════════════════════════════════════════════════════
const rows = <T>(snap: { docs: { id: string; data: () => unknown }[] }): T[] =>
  snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as T[]

/** Reservations for a provider, newest scheduled first. Optional status filter. */
export const getBookingsByProvider = async (uid: string, status?: Booking['status']): Promise<Booking[]> => {
  try {
    const clauses = [where('providerId', '==', uid), ...(status ? [where('status', '==', status)] : [])]
    const snap = await getDocs(query(collection(db, COLLECTIONS.bookings), ...clauses, orderBy('scheduledFor', 'desc')))
    return rows<Booking>(snap)
  } catch (e) {
    // A failed query must be LOUD — a missing index looks identical to an
    // empty list otherwise (root cause of the invisible-reservations bug).
    console.error('getBookingsByProvider query failed:', e)
    return []
  }
}

/**
 * LIVE reservations for one company — pushes every change the moment the
 * customer app writes it (new booking, cancellation, payment update), so the
 * partner never needs to refresh. Returns the unsubscribe function.
 */
export const subscribeBookingsByCompany = (
  uid: string,
  companyId: string,
  cb: (bookings: Booking[]) => void,
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.bookings),
    where('providerId', '==', uid), where('companyId', '==', companyId),
    orderBy('scheduledFor', 'desc'),
  )
  return onSnapshot(q,
    (snap) => cb(snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as Booking[]),
    (e) => { console.error('subscribeBookingsByCompany failed:', e); cb([]) },
  )
}

/** Reservations scoped to one company (subset of the provider's). */
export const getBookingsByCompany = async (uid: string, companyId: string): Promise<Booking[]> => {
  try {
    const snap = await getDocs(query(
      collection(db, COLLECTIONS.bookings),
      where('providerId', '==', uid), where('companyId', '==', companyId),
      orderBy('scheduledFor', 'desc'),
    ))
    return rows<Booking>(snap)
  } catch (e) {
    // A failed query must be LOUD — a missing index looks identical to an
    // empty list otherwise (root cause of the invisible-reservations bug).
    console.error('getBookingsByCompany query failed:', e)
    return []
  }
}

/** Ledger events for a provider, newest first. */
export const getLedgerByProvider = async (uid: string): Promise<LedgerEntry[]> => {
  try {
    const snap = await getDocs(query(
      collection(db, COLLECTIONS.ledger),
      where('providerId', '==', uid), orderBy('createdAt', 'desc'),
    ))
    return rows<LedgerEntry>(snap)
  } catch (e) {
    // A failed query must be LOUD — a missing index looks identical to an
    // empty list otherwise (root cause of the invisible-reservations bug).
    console.error('getLedgerByProvider query failed:', e)
    return []
  }
}


/** Payout batches for a provider, newest scheduled first. */
/** Earnings of ONE business, for a team Admin (who may not read the owner's
 *  other businesses). No orderBy: sorted here, so no extra index. */
export const getLedgerByCompany = async (companyId: string): Promise<LedgerEntry[]> => {
  try {
    const snap = await getDocs(query(collection(db, COLLECTIONS.ledger), where('companyId', '==', companyId)))
    const ms = (e: LedgerEntry) => (e.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0
    return rows<LedgerEntry>(snap).sort((a, b) => ms(b) - ms(a))
  } catch (e) { console.error('getLedgerByCompany failed:', e); return [] }
}

export const getPayoutsByProvider = async (uid: string): Promise<Payout[]> => {
  try {
    const snap = await getDocs(query(
      collection(db, COLLECTIONS.payouts),
      where('providerId', '==', uid), orderBy('scheduledFor', 'desc'),
    ))
    return rows<Payout>(snap)
  } catch (e) {
    // A failed query must be LOUD — a missing index looks identical to an
    // empty list otherwise (root cause of the invisible-reservations bug).
    console.error('getPayoutsByProvider query failed:', e)
    return []
  }
}

/** Admin marks a payout batch as sent (rules: admin write only). The
 *  partner's "versement envoyé" mail goes out best-effort afterwards; the
 *  server re-reads the payout, so only a batch that is really `paid` mails. */
export const markPayoutPaid = async (id: string, reference: string | null) => {
  await updateDoc(doc(db, COLLECTIONS.payouts, id), {
    status: 'paid', paidAt: serverTimestamp(), reference, updatedAt: serverTimestamp(),
  })
  void notifyDashboard({ kind: 'payout_sent', payoutId: id })
}

/**
 * Partner-side response to a booking request. Only 'confirmed' | 'declined',
 * and only on a booking they own — enforced again in firestore.rules, which
 * also freezes the money fields so a partner can't rewrite what they're owed.
 */
/** Door check-in for one scanned ticket. First scan of a confirmed booking
 *  marks it completed (the delivery event); every scan records the guest so
 *  a party's remaining tickets stay valid. */
export const checkInBookingGuest = async (id: string, guestId: string | null, firstScan: boolean) => {
  // Two shapes on purpose: `checkedInGuests` is what the dashboard reads;
  // `checkedInUids` / `checkedIn.<key>` / `checkedInCount` is what the app
  // and Samson's checkInBooking function read to flip a guest from
  // "confirmed" to "here" (Jordan P18 S6-1). Same keys as the QR carries.
  await updateDoc(doc(db, COLLECTIONS.bookings, id), {
    ...(firstScan ? { status: 'completed', checkedInAt: serverTimestamp() } : {}),
    ...(guestId ? { checkedInGuests: arrayUnion(guestId), checkedInUids: arrayUnion(guestId), [`checkedIn.${guestId}`]: new Date().toISOString(), checkedInCount: increment(1) } : {}),
    updatedAt: serverTimestamp(),
  })
}

/** Admin only (rules: admin write on /bookings): a card / PayDunya refund (never pawaPay)
 *  that the processor could not do (`refundState: 'manual_review'`) was sent
 *  by hand — close it out on the receipt so partner and member views agree.
 *  Additive fields on `payment`; the app reads only status/refundState. */
export const markRefundedManually = (bookingId: string, adminEmail: string, note: string) => loggedBooking(bookingId, async () => {
  const b = (await getDoc(doc(db, COLLECTIONS.bookings, bookingId))).data()
  if (!canCloseByHand(b?.payment)) throw new Error('Only pawaPay can close this refund.')
  await updateDoc(doc(db, COLLECTIONS.bookings, bookingId), {
    'payment.status': 'refunded', 'payment.refundState': 'refunded',
    'payment.refundedAt': new Date(), 'payment.refundSettledAt': new Date(),
    'payment.refundManual': { by: adminEmail, note: note.slice(0, 200), at: new Date() },
    updatedAt: serverTimestamp(),
  })
})

/** Split payment came up short (a co-payer was refunded or dropped after the
 *  rest had paid): the app flags the booking and leaves the partner's payout
 *  to be settled by hand. Records how, and re-bases the booking's payout on
 *  the money actually held so Earnings and payout readiness stop owing the
 *  full amount. `bookingTotal` is left alone — it is what the guests see. */
export const settlePayoutAdjustment = async (bookingId: string, adminEmail: string, note: string, payoutXof: number, commissionXof: number) => {
  await updateDoc(doc(db, COLLECTIONS.bookings, bookingId), {
    payoutAdjustmentNeeded: false,
    'payoutAdjustment.settled': { by: adminEmail, note: note.slice(0, 200), at: new Date(), payoutXof: Math.round(payoutXof) },
    payoutAmount: Math.round(payoutXof),
    commissionAmount: Math.round(commissionXof),
    updatedAt: serverTimestamp(),
  })
}

/** A co-payer's refund the processor rejected, sent by Palmera by hand. */
export const markCopayRefundedManually = async (bookingId: string, uid: string, adminEmail: string, note: string, stillPending: boolean) => {
  const b = (await getDoc(doc(db, COLLECTIONS.bookings, bookingId))).data()
  if (!canCloseByHand(b?.copayPayments?.[uid])) throw new Error('Only pawaPay can close this refund.')
  await updateDoc(doc(db, COLLECTIONS.bookings, bookingId), {
    [`copayRefunds.${uid}`]: 'refunded',
    [`copayRefundManual.${uid}`]: { by: adminEmail, note: note.slice(0, 200), at: new Date() },
    refundNeedsReview: stillPending,
    updatedAt: serverTimestamp(),
  })
}

/** Run a booking change and log it with what the booking was before. */
const loggedBooking = async (id: string, change: () => Promise<void>) => {
  const b = await getDoc(doc(db, COLLECTIONS.bookings, id)).then((s) => s.data(), () => null)
  await change()
  if (b) logActivity({ kind: 'booking', companyId: b.companyId, targetId: id, before: snapBooking(b) })
}
export const setBookingStatus = (id: string, status: 'confirmed' | 'declined' | 'no_show' | 'completed') => loggedBooking(id, async () => {
  await updateDoc(doc(db, COLLECTIONS.bookings, id), {
    status,
    ...(status === 'confirmed' ? { confirmedAt: serverTimestamp() } : {}),
    ...(status === 'completed' ? { checkedInAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  })
})

/** Suggest another time on a pending request. The booking stays pending until
 *  the member accepts (it then moves to this time and confirms) or declines. */
export const proposeBookingTime = (id: string, at: Date, note: string, uid: string) => loggedBooking(id, async () => {
  await updateDoc(doc(db, COLLECTIONS.bookings, id), {
    proposedTime: {
      at: Timestamp.fromDate(at),
      note: note.trim().slice(0, 300),
      status: 'open',
      proposedBy: uid,
      proposedAt: serverTimestamp(),
    },
    updatedAt: serverTimestamp(),
  })
})

// ── Partner payout details (companies/{id}/private/payout) ──────────────────
// Owner-entered in dashboard Settings; owner read/write, admin read (rules).
export const getPayoutProfile = async (companyId: string): Promise<CompanyPayoutProfile | null> => {
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.companies, companyId, SUB.privatePayout.col, SUB.privatePayout.doc))
    return snap.exists() ? (snap.data() as CompanyPayoutProfile) : null
  } catch { return null }
}

export const setPayoutProfile = async (companyId: string, data: Omit<CompanyPayoutProfile, 'updatedAt'>) => {
  await setDoc(doc(db, COLLECTIONS.companies, companyId, SUB.privatePayout.col, SUB.privatePayout.doc), {
    ...data,
    updatedAt: serverTimestamp(),
  })
  logActivity({ kind: 'payout', companyId, targetId: companyId, before: null })
}

/** Thrown when a listing was changed (by the partner, an admin or the AI
 *  connector) after the editor loaded it, so saving would overwrite that. */
export class ListingChangedError extends Error {
  constructor() { super('listing-changed'); this.name = 'ListingChangedError' }
}
/** `updatedAt` of a loaded listing in ms — what the editor passes back as `loadedUpdatedAt`. */
export const updatedAtMs = (e?: { updatedAt?: unknown } | null): number | null => {
  const t = e?.updatedAt as { toMillis?: () => number } | undefined
  return typeof t?.toMillis === 'function' ? t.toMillis() : null
}

/**
 * The ONE save path for the listing editor — both surfaces (onboarding company
 * page and /partner Listings) call this so the documents they write can never
 * drift. Finalizes schema invariants, writes the experience + options, and
 * returns the saved id/status for follow-ups (toasts, graduation).
 */
export const saveExperienceWithOptions = async (args: {
  companyName: string
  existingId?: string
  data: Partial<Experience>
  groups: (OptionGroup & { options: (Option & { _isNew?: boolean })[] })[]
  /** `updatedAtMs()` of the listing as the editor loaded it. When given, the
   *  save is refused if the listing has changed since. */
  loadedUpdatedAt?: number | null
}): Promise<{ id: string; status: Experience['status'] }> => {
  const { companyName, existingId, data, groups, loadedUpdatedAt } = args
  const paidOption = groups.some((g) => g.options.some((o) => optionHasPrice(o)))
  const isPaid = data.mode === 'paid'
  // The apps' Message button opens WhatsApp from the number on the LISTING,
  // so the company's booking WhatsApp rides along on every save.
  const company = data.companyId ? await getCompany(data.companyId).catch(() => null) : null
  const finalData: Partial<Experience> = {
    ...data,
    // The stored id is always the document's own (see addExperience).
    ...(existingId ? { id: existingId } : {}),
    ...(company ? { whatsapp: whatsappNumber(company.whatsapp) || null } : {}),
    // A women-only business makes every one of its listings women only.
    ...(company?.womenOnly ? { womenOnly: true } : {}),
    price: isPaid ? (data.price ?? null) : null,
    currency: isPaid || paidOption ? 'XOF' : null,
    guests: data.minGuests != null && data.maxGuests != null ? `${data.minGuests}–${data.maxGuests}` : '',
    provider: companyName || '',
    // Seasonal pricing (Jordan, Dec 3): keep only complete seasons, on paid listings.
    seasonalPrices: isPaid
      ? (data.seasonalPrices || [])
          .filter((s) => /^\d{2}-\d{2}$/.test(s.start || '') && /^\d{2}-\d{2}$/.test(s.end || '') && Math.round(Number(s.price)) > 0)
          .map((s) => ({ name: (s.name || '').trim().slice(0, 60), start: s.start, end: s.end, price: Math.round(Number(s.price)) }))
      : [],
    // Eric (Dec 4): clean the new listing fields (never write undefined).
    comingSoon: !!data.comingSoon,
    priceOnRequest: !!data.priceOnRequest,
    minAge: data.minAge && data.minAge > 0 ? Math.round(data.minAge) : null,
    occupancyPrices: isPaid
      ? (data.occupancyPrices || [])
          .filter((r) => Math.round(Number(r.guests)) > 0 && Math.round(Number(r.price)) > 0)
          .map((r) => ({ guests: Math.round(Number(r.guests)), price: Math.round(Number(r.price)) }))
          .sort((a, b) => a.guests - b.guests)
      : [],
    needsReview: [
      ...(!data.img ? ['photos'] : []),
      ...(!data.mapsLink ? ['coords'] : []),
    ],
  }
  // Someone else (the partner, an admin, the AI connector) changed this
  // listing after the editor loaded it: saving the editor's copy would
  // silently drop their add-ons. Refuse, and let the editor say so.
  if (existingId && loadedUpdatedAt != null) {
    const now = updatedAtMs((await getDoc(doc(db, COLLECTIONS.experiences, existingId))).data())
    if (now != null && now !== loadedUpdatedAt) throw new ListingChangedError()
  }

  const was = existingId ? await listingBefore(existingId) : null
  let id = existingId
  if (!id) { const ref = await addExperience(finalData); id = ref.id }

  // The listing and its options land in ONE batch: all of it saves or none
  // of it does. (This used to delete every option and re-create them one by
  // one, so an interrupted save lost whichever add-ons had not been
  // re-created yet.) Options the editor loaded keep their document id.
  const batch = writeBatch(db)
  if (existingId) batch.update(doc(db, COLLECTIONS.experiences, id), { ...finalData, updatedAt: serverTimestamp() })
  const optionsCol = collection(db, COLLECTIONS.experiences, id, SUB.options)
  const plan = planOptionWrites(existingId ? await getOptions(id) : [], groups)
  plan.sets.forEach((s) => batch.set(s.id ? doc(optionsCol, s.id) : doc(optionsCol), s.data))
  plan.deletes.forEach((oid) => batch.delete(doc(optionsCol, oid)))
  await batch.commit()
  if (existingId) logListing(id, was)
  else logActivity({ kind: 'listing', companyId: data.companyId, targetId: id, before: null })
  return { id, status: (finalData.status || 'draft') as Experience['status'] }
}

// ── Marketplace: suppliers + products (see docs/marketplace-plan.md) ──────
// All CRUD is client-SDK under the marketplace rules block; supplier docs
// are auto-id (uid claimed at first login), products are a FLAT collection
// so the partner store is one query.
export const getAllSuppliers = async (): Promise<Supplier[]> => {
  const snap = await getDocs(collection(db, 'suppliers'))
  return snap.docs.map(d => ({ ...d.data(), id: d.id }) as Supplier)
}

export const getSupplierByUid = async (uid: string): Promise<Supplier | null> => {
  const snap = await getDocs(query(collection(db, 'suppliers'), where('uid', '==', uid)))
  return snap.empty ? null : ({ id: snap.docs[0].id, ...snap.docs[0].data() } as Supplier)
}

// Concierge claim: an invited supplier signs in with the email the admin
// registered; the doc with that email and no uid becomes theirs.
export const claimSupplierByEmail = async (email: string, uid: string): Promise<Supplier | null> => {
  const snap = await getDocs(query(collection(db, 'suppliers'), where('email', '==', email)))
  const doc0 = snap.docs.find(d => !d.data().uid)
  if (!doc0) return null
  await updateDoc(doc(db, 'suppliers', doc0.id), { uid, updatedAt: serverTimestamp() })
  return { id: doc0.id, ...doc0.data(), uid } as Supplier
}

export const createSupplier = async (data: Partial<Supplier>) => {
  const ref = await addDoc(collection(db, 'suppliers'), {
    uid: null, status: 'active', commissionRate: 0.1, ...data,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  })
  return ref.id
}

export const updateSupplier = async (id: string, data: Partial<Supplier>) => {
  await updateDoc(doc(db, 'suppliers', id), { ...data, updatedAt: serverTimestamp() })
}

export const getProductsBySupplier = async (supplierId: string): Promise<SupplyProduct[]> => {
  const snap = await getDocs(query(collection(db, 'products'), where('supplierId', '==', supplierId)))
  return snap.docs.map(d => ({ ...d.data(), id: d.id }) as SupplyProduct)
}

export const getLiveProducts = async (): Promise<SupplyProduct[]> => {
  const snap = await getDocs(query(collection(db, 'products'), where('status', '==', 'live')))
  return snap.docs.map(d => ({ ...d.data(), id: d.id }) as SupplyProduct)
}

export const addSupplyProduct = async (data: Partial<SupplyProduct>) => {
  const ref = await addDoc(collection(db, 'products'), {
    status: 'live', photo: null, stock: 0, ...data,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  })
  return ref.id
}

export const updateSupplyProduct = async (id: string, data: Partial<SupplyProduct>) => {
  await updateDoc(doc(db, 'products', id), { ...data, updatedAt: serverTimestamp() })
}

export const deleteSupplyProduct = async (id: string) => {
  await deleteDoc(doc(db, 'products', id))
}

export const getSupplyOrdersByPartner = async (partnerId: string): Promise<SupplyOrder[]> => {
  const snap = await getDocs(query(collection(db, 'supply_orders'), where('partnerId', '==', partnerId)))
  return snap.docs.map(d => ({ ...d.data(), id: d.id }) as SupplyOrder)
}

// Dépôt-vente v4 reads (docs/marketplace-api.md). Writes to supply_orders go
// through /api/marketplace/orders — never from the client.
export const getSupplyOrdersBySupplier = async (supplierId: string): Promise<SupplyOrder[]> => {
  const snap = await getDocs(query(collection(db, 'supply_orders'), where('supplierId', '==', supplierId)))
  return snap.docs.map(d => ({ ...d.data(), id: d.id }) as SupplyOrder)
}

export const getAllSupplyOrders = async (): Promise<SupplyOrder[]> => {
  const snap = await getDocs(collection(db, 'supply_orders'))
  return snap.docs.map(d => ({ ...d.data(), id: d.id }) as SupplyOrder)
}

/** The business's card on file (server-written; owner + admin read). */
export const getCompanyBilling = async (companyId: string): Promise<CompanyBilling | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.companies, companyId, 'private', 'billing'))
  return snap.exists() ? (snap.data() as CompanyBilling) : null
}

export const getSupplierLedger = async (supplierId?: string): Promise<SupplierLedgerEntry[]> => {
  const base = collection(db, 'supplier_ledger')
  const snap = await getDocs(supplierId ? query(base, where('supplierId', '==', supplierId)) : base)
  return snap.docs.map(d => ({ ...d.data(), id: d.id }) as SupplierLedgerEntry)
}

// ── Company staff (invite → claim, mirrors the supplier pattern) ───────────
export const getStaffByCompany = async (providerId: string, companyId: string): Promise<StaffMember[]> => {
  // providerId is in the query so the list is PROVABLE against the read rule
  // (rules can't scan: a companyId-only query gets denied wholesale).
  const snap = await getDocs(query(collection(db, 'staff'), where('providerId', '==', providerId), where('companyId', '==', companyId)))
  return snap.docs.map(d => ({ ...d.data(), id: d.id }) as StaffMember)
}

export const inviteStaff = async (data: Pick<StaffMember, 'companyId' | 'providerId' | 'email' | 'name' | 'role'> & { invitedBy?: string }) => {
  const email = data.email.trim().toLowerCase()
  const ref = await addDoc(collection(db, 'staff'), {
    ...data, email, uid: null, status: 'active',
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  })
  logActivity({ kind: 'team', companyId: data.companyId, targetId: ref.id, before: null })
  // Tell the invitee — best-effort, the invite stands even if the mail fails.
  void notifyDashboard({ kind: 'staff_invite', companyId: data.companyId, email, name: data.name, role: data.role })
}

/** Change a member's role. The access doc carries the role the rules read,
 *  so it moves with the invite. */
export const setStaffRole = async (m: StaffMember, role: StaffMember['role']) => {
  await updateDoc(doc(db, 'staff', m.id!), { role, updatedAt: serverTimestamp() })
  if (m.uid) await updateDoc(doc(db, 'staff_access', `${m.companyId}_${m.uid}`), { role, updatedAt: serverTimestamp() })
  logActivity({ kind: 'team', companyId: m.companyId, targetId: m.id!, before: snapTeam({ ...m }) })
}

/**
 * Every business this person is on the team of. Accepts any invite still
 * waiting on their verified email first (accepting = their access doc + uid
 * on the invite), then returns the active memberships. A read that fails is
 * tried again, then THROWS: an empty list means "on no team", and the
 * dashboard sends those people away (Jordan, Dec 28 #96).
 */
export const getTeamMemberships = async (user: { uid: string; email?: string | null; emailVerified?: boolean }): Promise<StaffMember[]> => {
  const read = async (field: 'email' | 'uid', value: string) => {
    const q = query(collection(db, 'staff'), where(field, '==', value))
    try { return await getDocs(q) } catch { await new Promise((r) => setTimeout(r, 800)); return getDocs(q) }
  }
  if (user.email && user.emailVerified) {
    const pending = await read('email', user.email.toLowerCase())
    for (const d of pending.docs) {
      const x = d.data()
      if (x.uid || x.status !== 'active') continue
      try {
        await setDoc(doc(db, 'staff_access', `${x.companyId}_${user.uid}`), {
          companyId: x.companyId, uid: user.uid, role: x.role, staffDocId: d.id, createdAt: serverTimestamp(),
        })
        await updateDoc(doc(db, 'staff', d.id), { uid: user.uid, updatedAt: serverTimestamp() })
      } catch (e) { console.error('accept invite failed:', e) }
    }
  }
  const snap = await read('uid', user.uid)
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as StaffMember).filter((m) => m.status === 'active')
}

export const setStaffStatus = async (id: string, status: StaffMember['status']) => {
  await updateDoc(doc(db, 'staff', id), { status, updatedAt: serverTimestamp() })
}

export const deleteStaff = async (id: string) => { await deleteDoc(doc(db, 'staff', id)) }

export const getStaffByUid = async (uid: string): Promise<StaffMember | null> => {
  const snap = await getDocs(query(collection(db, 'staff'), where('uid', '==', uid)))
  const active = snap.docs.find(d => d.data().status === 'active')
  return active ? ({ ...active.data(), id: active.id } as StaffMember) : null
}

export const claimStaffByEmail = async (email: string, uid: string): Promise<StaffMember | null> => {
  const snap = await getDocs(query(collection(db, 'staff'), where('email', '==', email.toLowerCase())))
  const doc0 = snap.docs.find(d => !d.data().uid && d.data().status === 'active')
  if (!doc0) return null
  const data = doc0.data()
  // The access doc is what booking rules key on — created by the invitee,
  // validated by rules against the invite itself.
  await setDoc(doc(db, 'staff_access', `${data.companyId}_${uid}`), {
    companyId: data.companyId, uid, role: data.role, staffDocId: doc0.id, createdAt: serverTimestamp(),
  })
  await updateDoc(doc(db, 'staff', doc0.id), { uid, updatedAt: serverTimestamp() })
  return { id: doc0.id, ...data, uid } as StaffMember
}

/** Send the invitation again. Someone with no account gets one, with a link
 *  to choose their password (Jordan, Dec 28 #96). */
export const resendInvite = (m: StaffMember) => notifyDashboard({ kind: 'staff_invite', companyId: m.companyId, email: m.email!, name: m.name, role: m.role })

/** Revoke = kill the access doc (the actual power) + mark the invite. */
export const revokeStaff = async (m: StaffMember) => {
  if (m.uid) await deleteDoc(doc(db, 'staff_access', `${m.companyId}_${m.uid}`)).catch(() => {})
  await updateDoc(doc(db, 'staff', m.id!), { status: 'revoked', updatedAt: serverTimestamp() })
  logActivity({ kind: 'team', companyId: m.companyId, targetId: m.id!, before: snapTeam({ ...m }) })
}

/** Bookings for a company, for STAFF (no providerId available client-side). */
export const subscribeBookingsForStaff = (companyId: string, cb: (bs: Booking[]) => void): (() => void) =>
  onSnapshot(query(collection(db, COLLECTIONS.bookings), where('companyId', '==', companyId)),
    (snap) => cb(snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as Booking[]),
    (e) => { console.error('subscribeBookingsForStaff failed:', e); cb([]) },
  )

// ── Orders at the event (event_orders) ──────────────────────────────────────
/** Live orders of one business, newest first. The query carries only
 *  `companyId`, which is what the rules can prove for the owner and the team. */
export const subscribeEventOrders = (companyId: string, cb: (os: EventOrder[]) => void): (() => void) =>
  onSnapshot(query(collection(db, COLLECTIONS.eventOrders), where('companyId', '==', companyId)),
    (snap) => cb((snap.docs.map((d) => ({ ...(d.data() as object), id: d.id })) as EventOrder[])
      .sort((a, b) => ((b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0) - ((a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0))),
    (e) => { console.error('subscribeEventOrders failed:', e); cb([]) },
  )
/** Hand the order over: paid → served. */
export const serveEventOrder = async (id: string, uid: string) => {
  await updateDoc(doc(db, COLLECTIONS.eventOrders, id), { status: 'served', servedAt: serverTimestamp(), servedBy: uid })
}
