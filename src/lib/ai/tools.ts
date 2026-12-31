// The tools the AI connector exposes (server-only). Each has a scope:
//   read    — look things up
//   write   — create and edit listings that are NOT live (drafts, unpublished),
//             and set up a business that has nothing live yet
//   publish — anything a member sees at once: publish/unpublish, editing a
//             live listing or a business with live listings, Featured tonight
// Listings are written with the Admin SDK in exactly the shape the partner
// editor saves (see ./listing.ts). Members' contact details never leave here:
// bookings come back with a first name only.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import type { CancellationTier, Experience, Option } from '@/lib/schema'
import { MAIN_CATEGORIES, MAIN_CATEGORY_IDS, subcategoriesFor, takesMenu, categoryLabel, isMainCategoryId } from '@/lib/categories'
import { buildListing, inputFromExisting, publishBlockers, DAYS, LISTING_LANGUAGES, SET_TYPES, TIERS, type ListingInput, type ListingRefs } from './listing'
import { logAudit, type AiKeyCtx, type AiScope } from './keys'
import { BUSINESS_TOOLS } from './business'
import { ADMIN_TOOLS } from './admin-tools'
import { INTEREST_SCHEMA } from './interest-schema'
import { IntakeError, createIntakeLink, intakeForCompany } from '@/lib/partner-intake'
import { MediaError, importMenu, importPhoto, isOwnMedia, photosOnPage } from '@/lib/media-import'
import { findPlace, resolveMapsLink } from '@/lib/maps-resolve'
import { parseMapsLink } from '@/lib/maps-link'
import { keepOptionSettings, optionHasPrice } from '@/lib/listing-options'
import { BillError, cancelBill, createBill, getBill, listBills, sendBill, updateBill, BILL_MAX_LINES, BILL_MAX_PAYERS, type BillView } from '@/lib/bills'
import { WebPayError } from '@/lib/web-pay'
import { makeBillLink } from '@/lib/web-pay-server'
import { contractState, saveContract, resetContract } from '@/lib/partner-contract'
import { ContractError, standardContract, type ContractPair } from '@/lib/contract-shape'
import { RewardsError, getRewardsPartners, saveRewardsPartners } from '@/lib/rewards-partners'
import { PushError, PUSH_BODY_MAX, PUSH_TITLE_MAX, cancelPush, listPushes, requestPush } from '@/lib/push-requests'
import { CurationError, getHandpickedPicks, saveHandpickedPicks, setHandpicked, removeHandpicked, getOrdering, saveOrdering } from '@/lib/curation'
import { UploadError, createUploadLink, uploadsById, UPLOAD_LINK_HOURS, UPLOAD_MAX_FILES } from '@/lib/upload-links'
import { PartnerError, addCompany, createPartner, deleteListing, partnerByEmail, setCompanyMedia, updateCompanyProfile, COMPANY_FIELDS, COMPANY_GALLERY_MAX } from '@/lib/admin-partners'

type Doc = FirebaseFirestore.DocumentData
type Json = Record<string, unknown>
export class ToolError extends Error {}

/** The partner a contract tool is about: by provider id, or by one of their businesses. */
async function contractPartner(a: Record<string, unknown>): Promise<string> {
  if (a.providerId) return String(a.providerId).trim()
  const id = String(a.companyId ?? '').trim()
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(id)) throw new ToolError('give companyId or providerId')
  const co = await adminDb().collection('companies').doc(id).get()
  if (!co.exists || !co.data()?.providerId) throw new ToolError('that business does not exist')
  return String(co.data()!.providerId)
}
const blockOut = (b: { kind: string; text?: string; items?: string[] }) => (b.kind === 'ul' ? b.items ?? [] : b.kind === 'h' ? `## ${b.text}` : b.text ?? '')

export interface ToolDef {
  name: string
  title: string
  description: string
  scope: AiScope
  /** Exists only for a business's own connection. */
  businessOnly?: boolean
  inputSchema: Json
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
  run: (args: Json, key: AiKeyCtx) => Promise<unknown>
}

// ── shared reads ────────────────────────────────────────────────────────────
const iso = (v: unknown): string | null => {
  const t = v as { toDate?: () => Date } | null
  if (t && typeof t.toDate === 'function') return t.toDate().toISOString()
  return v instanceof Date ? v.toISOString() : null
}
const str = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max)
const idArg = (v: unknown, what: string) => {
  const s = str(v, 128)
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(s)) throw new ToolError(`${what} is required (an id from a list tool)`)
  return s
}

async function refsFor(companyId: string): Promise<ListingRefs> {
  const db = adminDb()
  const [co, markets, policies] = await db.getAll(db.collection('companies').doc(companyId), db.collection('config').doc('markets'), db.collection('config').doc('policies'))
  if (!co.exists) throw new ToolError(`company ${companyId} not found (call list_companies)`)
  const c = co.data() as Doc
  const enabledCities = ((markets.data()?.cities ?? []) as { id: string; enabled?: boolean }[]).filter((x) => x.enabled).map((x) => String(x.id).toLowerCase())
  const tiers = (policies.data()?.tiers ?? {}) as Record<string, { cancelDeadlineHours?: unknown }>
  const tierHours: Partial<Record<CancellationTier, number>> = {}
  for (const t of TIERS) { const n = Number(tiers[t]?.cancelDeadlineHours); if (Number.isFinite(n)) tierHours[t] = n }
  return { company: { id: co.id, name: str(c.name), providerId: str(c.providerId, 128), city: str(c.city, 60), whatsapp: str(c.whatsapp, 40) }, enabledCities, tierHours }
}

const listingRow = (id: string, e: Doc) => ({
  id, title: e.title || '', company: e.provider || '', companyId: e.companyId || '', city: e.city || '', status: e.status || 'draft',
  mainCategory: e.mainCategory ?? null, subcategory: e.subcategory ?? null,
  mode: e.mode || null, price: e.price ?? null, priceUnit: e.priceUnit ?? null,
  hasPhoto: !!e.img, onMap: typeof e.lat === 'number' && typeof e.lng === 'number', missingToPublish: publishBlockers(e as Partial<Experience>),
  dashboardUrl: `https://www.palmeraexp.com/admin/companies/${e.companyId || ''}`,
})

async function loadListing(id: string) {
  const db = adminDb()
  const ref = db.collection('experiences').doc(id)
  const [snap, opts] = await Promise.all([ref.get(), ref.collection('options').get()])
  if (!snap.exists) throw new ToolError(`listing ${id} not found (call list_listings)`)
  return { ref, e: snap.data() as Doc, options: opts.docs.map((d) => ({ ...(d.data() as Option), id: d.id })) }
}

const needScope = (key: AiKeyCtx, scope: AiScope, why: string) => {
  if (!key.scopes.includes(scope)) throw new ToolError(`this connection is not allowed to ${why}. An admin can switch that on for it at https://www.palmeraexp.com/admin/ai ("Allow live changes" next to the connection); there is no need to connect again.`)
}
/** Changing something members can see needs the person's yes in the chat
 *  first: the assistant shows what will change, asks, and only then repeats
 *  the call with `confirmLive: true` (Eric, Dec 4). */
const needLiveConfirm = (a: Json, what: string, changes: string[]) => {
  if (a.confirmLive === true || a.dryRun === true) return
  throw new ToolError(`${what} is LIVE, so members see this change at once. Nothing was changed. Show the user exactly what will change (${changes.join(', ')}) and ask them to approve it in the chat. When they say yes, call again with the same values and confirmLive: true.`)
}
const CONFIRM_LIVE = { type: 'boolean', description: 'Only for something that is live. Send true after the user has seen the change and approved it in the chat.' }

// ── listing input schema, shared by create and update ───────────────────────
const TIME = { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', description: '24h HH:MM, Dakar time' }
const LISTING_PROPS: Json = {
  title: { type: 'string', maxLength: 120, description: 'Name of the experience as members see it.' },
  description: { type: 'string', maxLength: 4000 },
  mainCategory: { type: 'string', enum: MAIN_CATEGORIES.map((m) => m.id), description: 'The app\'s six main categories.' },
  subcategory: { type: ['string', 'null'], description: 'A subcategory id under mainCategory (see listing_options). Omit to let the app classifier pick from the title.' },
  city: { type: 'string', description: 'Enabled market id, lowercase (see listing_options). Defaults to the company\'s city.' },
  location: { type: 'string', maxLength: 200, description: 'Neighbourhood or address line shown on the listing.' },
  mapsLink: { type: ['string', 'null'], description: 'Google Maps https link. Required before publishing. A link with coordinates in it, or a maps.app.goo.gl short link, also places the map pin. A search link (…/maps/search/?api=1&query=Some+Place) does NOT: send pin as well.' },
  pin: { type: ['object', 'null'], additionalProperties: false, required: ['lat', 'lng'], description: 'Where the listing sits on the app\'s map. Without it the listing is not on the map. Get candidates from find_place and confirm the right one with the user; never guess coordinates. With a pin and no mapsLink, a Maps link is written from the pin.',
    properties: { lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 } } },
  mode: { type: 'string', enum: ['paid', 'reservation'], description: 'paid = members pay in the app; reservation = free booking. Defaults from price.' },
  price: { type: ['integer', 'null'], minimum: 0, description: 'Base price in XOF, tax included. Required when paid, with one exception: when the options carry the whole price (ticket tiers, tables), send mode "paid" and price 0.' },
  priceOnRequest: { type: 'boolean', description: 'No public price: the guest sends a request and the business answers with a price. Do not combine with price or mode "paid".' },
  seasonalPrices: { type: 'array', maxItems: 12, description: 'Paid listings: yearly seasons with their own price. Dates are inclusive and may wrap the new year; the first match wins. Giving this on an update replaces all seasons.',
    items: { type: 'object', additionalProperties: false, required: ['start', 'end', 'price'], properties: { name: { type: 'string', maxLength: 60 }, start: { type: 'string', pattern: '^\\d{2}-\\d{2}$', description: 'MM-DD' }, end: { type: 'string', pattern: '^\\d{2}-\\d{2}$', description: 'MM-DD' }, price: { type: 'integer', minimum: 1 } } } },
  occupancyPrices: { type: 'array', maxItems: 20, description: 'Stays: nightly price by number of guests, replacing price for that party size. Giving this on an update replaces the list.',
    items: { type: 'object', additionalProperties: false, required: ['guests', 'price'], properties: { guests: { type: 'integer', minimum: 1 }, price: { type: 'integer', minimum: 1 } } } },
  comingSoon: { type: 'boolean', description: 'Show the listing with a "Coming soon" label and switch booking off.' },
  private: { type: 'boolean', description: 'A private event: only the invited phones see it in the app (once the apps support it).' },
  invitedPhones: { type: 'array', maxItems: 500, items: { type: 'string' }, description: 'For a private event: phone numbers with country code. Replaces the whole list.' },
  recurring: { type: 'boolean', description: 'Guests may book it as a repeating booking (a weekly class). Takes effect once the apps support it.' },
  othersCanJoin: { type: 'boolean', description: 'false hides the "others joining" counter at checkout (a table that sets the party size). Default true.' },
  minAge: { type: ['integer', 'null'], minimum: 0, maximum: 99, description: 'Minimum age, for example 18. Guests confirm it when they book.' },
  womenOnly: { type: 'boolean', description: 'For women only: the app and the website show the "Women only" label on the listing.' },
  priceUnit: { type: 'string', enum: ['flat', 'per_person'], description: 'flat = for the whole group; per_person = multiplied by guests. Default flat.' },
  confirmationType: { type: 'string', enum: ['instant', 'provider_confirmed'], description: 'instant = confirmed on booking; provider_confirmed = the business accepts each request (default).' },
  cancellationTier: { type: 'string', enum: TIERS, description: 'Free-cancellation window: flexible 24h, moderate 48h (default), strict 3 days, firm 5 days, week 7 days, two_weeks 14 days, month 30 days, non_refundable never refunded (party tickets). The same list as the dashboard editor.' },
  cancellationNote: { type: ['string', 'null'], maxLength: 300, description: 'One sentence saved with the cancellation terms, for example "Tables are refunded only if the service falls short."' },
  minGuests: { type: 'integer', minimum: 1 },
  maxGuests: { type: 'integer', minimum: 0, description: '0 = no limit. Default 10.' },
  event: { type: ['object', 'null'], description: 'For a one-time dated event. Do not combine with hours. An end at or before the start means the next day (23:00 to 05:00).', additionalProperties: false, required: ['date'],
    properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, start: TIME, end: TIME } },
  hours: { type: ['object', 'null'], description: 'Weekly bookable hours for an ongoing listing. Defaults to 09:00–18:00 every day. Not used for stays.', additionalProperties: false, required: ['open', 'close'],
    properties: { open: TIME, close: TIME,
      days: { type: 'array', items: { type: 'string', enum: [...DAYS] }, description: 'Open days. Empty or omitted = every day.' },
      byDay: { type: 'object', description: 'Per-day overrides keyed by Mon..Sun: {open, close}, or null for closed.', additionalProperties: { type: ['object', 'null'], properties: { open: TIME, close: TIME } } } } },
  checkInTime: { ...TIME, description: 'Stays only. Default 15:00.' },
  checkOutTime: { ...TIME, description: 'Stays only. Default 11:00.' },
  minNights: { type: ['integer', 'null'], minimum: 1, description: 'Stays only. Default 1.' },
  includes: { type: 'array', items: { type: 'string', maxLength: 160 }, description: 'What is included.' },
  highlights: { type: 'array', items: { type: 'string', maxLength: 160 }, description: 'Selling points, a few short lines.' },
  excludes: { type: 'array', items: { type: 'string', maxLength: 160 } },
  languages: { type: 'array', items: { type: 'string', enum: [...LISTING_LANGUAGES] } },
  dressCode: { type: ['string', 'null'], maxLength: 160 },
  optionGroups: { type: 'array', maxItems: 12, description: 'Choices and extras. A "choice" is a question the guest must answer by picking exactly one option (duration, room type), and each option can carry a price. "extras" are optional add-ons the guest may add several of. Options are saved cheapest first inside each set, which is the order guests see. Giving this on an update REPLACES all groups and options.',
    items: { type: 'object', additionalProperties: false, required: ['name', 'kind', 'options'], properties: {
      name: { type: 'string', maxLength: 80 }, kind: { type: 'string', enum: ['choice', 'extras'] },
      type: { type: ['string', 'null'], enum: [...SET_TYPES, null], description: 'For an extras set that is one of these, so the app gives it its own section: tickets (ticket types; the tickets bought are the party), tables (VIP tables, set peopleIncluded on each), bottles (bottle packages), extra_guests (extra people by age band, usually perNight on a stay).' },
      options: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'object', additionalProperties: false, required: ['name'], properties: {
        name: { type: 'string', maxLength: 80 }, price: { type: 'integer', minimum: 0, description: 'XOF added to the total. 0 = free.' },
        description: { type: 'string', maxLength: 300 }, maxQuantity: { type: 'integer', minimum: 1, maximum: 99, description: 'Most a guest can take in one booking. It is not a stock limit.' },
        perNight: { type: 'boolean', description: 'Stays: charged once per night instead of once per booking.' },
        availableUntil: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$', description: 'The option leaves the app at this moment (an early bird ticket). YYYY-MM-DDTHH:MM, Dakar time.' },
        peopleIncluded: { type: ['integer', 'null'], minimum: 1, maximum: 100, description: 'Tables: people the table includes.' },
        peopleMin: { type: ['integer', 'null'], minimum: 1, maximum: 100, description: 'Tables that seat a range ("9 to 12 people"): the smallest party. Send with peopleMax.' },
        peopleMax: { type: ['integer', 'null'], minimum: 1, maximum: 100, description: 'Tables that seat a range: the largest party.' },
        minimumSpend: { type: 'boolean', description: 'Tables: the price is a minimum spend, paid in full up front and credited at the venue.' },
        stock: { type: ['integer', 'null'], minimum: 0, description: 'Tickets and tables: how many can be sold for one night. Leave out for no limit.' },
        soldOutside: { type: ['integer', 'null'], minimum: 0, description: 'Dated events: of that stock, how many the venue sold outside Palmera. Taken off what is left.' },
        soldOnWebsite: { type: 'boolean', description: 'false = sold in the app only, not on palmeraexp.com. For an event already live, use set_website_tickets instead.' },
        soldOut: { type: 'boolean', description: 'Sold out: taken off sale now. It stays on the listing so it can go back on sale; apps that support it show it greyed.' },
        hidden: { type: 'boolean', description: 'Switched off: not shown in the app, kept on the listing for later (a table type not offered for now).' },
        occupancyPrices: { type: 'array', maxItems: 20, description: 'The option\'s price by number of guests, like a hotel rate card: half board is [{guests:1,price:10000},{guests:2,price:20000}]. A party pays the row for its size, else the next larger row, else the last row. Use this instead of price (price is then set to the smallest party\'s row). Not for tickets, tables or extra_guests sets. With perNight the amounts are per night. The apps do not read this table yet: until they do, every party is charged the first row, so say so when you set it on a live listing.',
          items: { type: 'object', additionalProperties: false, required: ['guests', 'price'], properties: { guests: { type: 'integer', minimum: 1, maximum: 50 }, price: { type: 'integer', minimum: 0 } } } } } } } } } },
}
// ── business profile schema, shared by create_company and update_company ────
const COMPANY_PROPS: Json = {
  name: { type: 'string', maxLength: 120, description: 'Trading name, as guests know it. Shown in the app.' },
  legalName: { type: 'string', maxLength: 160, description: 'Registered company name, used on the partner agreement. Never shown to guests.' },
  businessType: { type: 'string', maxLength: 80, description: 'Legal form, e.g. SARL, sole proprietor.' },
  category: { type: 'string', description: 'A business category id (see businessCategories in listing_options).' },
  city: { type: 'string', description: 'Enabled market id (see listing_options).' },
  categories: { type: 'array', items: { type: 'string', enum: MAIN_CATEGORIES.map((m) => m.id) }, description: 'Every app main category the business operates in. A hotel with a restaurant and a spa lists three.' },
  address: { type: 'string', maxLength: 200 },
  mapsLink: { type: ['string', 'null'], description: 'Google Maps https link.' },
  websiteOrSocial: { type: ['string', 'null'], maxLength: 300 },
  phone: { type: 'string', maxLength: 40, description: 'Business phone.' },
  whatsapp: { type: 'string', maxLength: 40, description: 'Business WhatsApp for bookings.' },
  email: { type: ['string', 'null'], description: 'Business contact email. This is not the login.' },
  instagram: { type: ['string', 'null'], maxLength: 120 },
  tiktok: { type: ['string', 'null'], maxLength: 120 },
  description: { type: ['string', 'null'], maxLength: 400, description: 'Two or three sentences guests see on the business card.' },
}
const pickCompanyArgs = (a: Json): Json => Object.fromEntries(COMPANY_FIELDS.filter((k) => k in a).map((k) => [k, a[k]]))
/** Validation problems from the shared partner code come back as tool errors. */
const asTool = async <T>(run: () => Promise<T>): Promise<T> => {
  try { return await run() } catch (e) { if (e instanceof PartnerError || e instanceof IntakeError) throw new ToolError(e.message); throw e }
}

const pickListing = (a: Json): ListingInput => Object.fromEntries(Object.keys(LISTING_PROPS).filter((k) => k in a).map((k) => [k, a[k]])) as ListingInput

async function writeOptions(ref: FirebaseFirestore.DocumentReference, groups: { options: Option[] }[]) {
  const db = adminDb()
  const existing = await ref.collection('options').get()
  const batch = db.batch()
  // Same name = same option: its id (printed QR codes) and its settings stay.
  const rows = keepOptionSettings(existing.docs.map((d) => ({ ...(d.data() as Option), id: d.id })), groups.flatMap((g) => g.options))
  const kept = new Set(rows.map((r) => r.id))
  existing.docs.forEach((d) => { if (!kept.has(d.id)) batch.delete(d.ref) })
  for (const r of rows) batch.set(r.id ? ref.collection('options').doc(r.id) : ref.collection('options').doc(), r.data)
  await batch.commit()
}

// ── the tools ───────────────────────────────────────────────────────────────
const BILL_FIELDS = {
  title: { type: 'string', maxLength: 120, description: 'What the bill is for, for example "New Year stay, 21 guests".' },
  startDate: { type: ['string', 'null'], description: 'First day, YYYY-MM-DD.' }, endDate: { type: ['string', 'null'], description: 'Last day, YYYY-MM-DD.' },
  dueDate: { type: ['string', 'null'], description: 'Pay by, YYYY-MM-DD.' },
  note: { type: 'string', maxLength: 500 },
  payers: { type: 'array', maxItems: BILL_MAX_PAYERS, description: 'The people who pay.', items: { type: 'object', additionalProperties: false, required: ['name'], properties: { id: { type: 'string', description: 'Keep the id from get_bill when changing a bill.' }, name: { type: 'string' }, phone: { type: 'string', description: 'With country code, for example +221770000000.' } } } },
  lines: { type: 'array', maxItems: BILL_MAX_LINES, items: { type: 'object', additionalProperties: false, required: ['description', 'unitPrice'], properties: { id: { type: 'string', description: 'Keep the id from get_bill when changing a bill.' }, description: { type: 'string' }, unitPrice: { type: 'integer', minimum: 0, description: 'Whole XOF, for one.' }, qty: { type: 'integer', minimum: 1, maximum: 999, description: 'Default 1.' }, payer: { type: 'string', description: 'The name (or id) of the person on the bill who owes this line. Leave out when anyone can take it.' } } } },
} as const
async function billTool<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn() } catch (e) { if (e instanceof BillError || e instanceof WebPayError) throw new ToolError(e.message); throw e }
}
/** The bill with its pay links in `web`. When it cannot have one, `webNote` says why. */
async function withPayLinks(b: BillView, by: string): Promise<BillView & { webNote?: string }> {
  if (b.web?.state === 'waiting' || b.status !== 'draft') return b
  try { await makeBillLink(b.id, by); return await getBill(b.id) } catch (e) { if (e instanceof WebPayError) return { ...b, webNote: `No pay link: ${e.message}` }; throw e }
}

export const TOOLS: ToolDef[] = [
  {
    name: 'business_overview', title: 'How the business is doing', scope: 'read', businessOnly: true,
    description: 'This business at a glance: its listings by status and its reservations by status, with what is coming up in the next 7 days.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { companyId: { type: 'string' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const db = adminDb(), co = idArg(a.companyId, 'companyId')
      const [c, exps, bks] = await Promise.all([db.collection('companies').doc(co).get(), db.collection('experiences').where('companyId', '==', co).get(), db.collection('bookings').where('companyId', '==', co).get()])
      const count = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) => docs.reduce<Record<string, number>>((m, d) => { const k = String(d.data().status || 'unknown'); m[k] = (m[k] || 0) + 1; return m }, {})
      const now = Date.now(), week = now + 7 * 86400_000
      const next = bks.docs.map((d) => d.data()).filter((b) => { const t = b.scheduledFor?.toMillis?.() ?? 0; return ['pending', 'confirmed'].includes(b.status) && t >= now && t <= week })
      return { business: String(c.data()?.name || ''), listings: count(exps.docs), reservations: count(bks.docs), next7Days: { reservations: next.length, guests: next.reduce((t, b) => t + (Number(b.guestCount) || 1), 0) } }
    },
  },
  {
    name: 'overview', title: 'Palmera overview', scope: 'read',
    description: 'Headline numbers for Palmera right now: live listings by city, businesses, bookings by status, and delivered revenue this month (XOF).',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true },
    run: async () => {
      const db = adminDb()
      const [exps, cos, bks] = await Promise.all([db.collection('experiences').get(), db.collection('companies').get(), db.collection('bookings').get()])
      const live = exps.docs.filter((d) => d.data().status === 'published')
      const byCity: Record<string, number> = {}
      live.forEach((d) => { const c = String(d.data().city || 'unknown'); byCity[c] = (byCity[c] || 0) + 1 })
      const real = bks.docs.map((d) => d.data()).filter((b) => typeof b.providerId === 'string' && typeof b.bookingTotal === 'number')
      const byStatus: Record<string, number> = {}
      real.forEach((b) => { byStatus[b.status || 'unknown'] = (byStatus[b.status || 'unknown'] || 0) + 1 })
      const now = new Date(); const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      const delivered = real.filter((b) => { const when = b.scheduledFor?.toDate?.() as Date | undefined; return when && when >= monthStart && (b.status === 'completed' || (b.status === 'confirmed' && when < now)) })
      return {
        listings: { live: live.length, drafts: exps.docs.filter((d) => d.data().status === 'draft').length, total: exps.size, liveByCity: byCity },
        businesses: cos.size,
        bookings: { total: real.length, byStatus },
        thisMonth: { deliveredBookings: delivered.length, deliveredRevenueXof: delivered.reduce((t, b) => t + (b.bookingTotal || 0), 0) },
      }
    },
  },
  {
    name: 'listing_options', title: 'Valid values for a listing', scope: 'read',
    description: 'The values a listing or a business may use: enabled cities, business categories, the six main categories with their subcategories, cancellation tiers with their hours, languages and weekdays. Call this before create_listing or create_company if unsure of an id.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true },
    run: async () => {
      const db = adminDb()
      const [markets, policies, bizCats] = await db.getAll(db.collection('config').doc('markets'), db.collection('config').doc('policies'), db.collection('config').doc('categories'))
      const tiers = (policies.data()?.tiers ?? {}) as Record<string, { cancelDeadlineHours?: unknown }>
      return {
        businessCategories: ((bizCats.data()?.categories ?? []) as { id: string; name: string; enabled?: boolean }[]).filter((c) => c.enabled).map((c) => ({ id: c.id, name: c.name })),
        cities: ((markets.data()?.cities ?? []) as { id: string; name: string; enabled?: boolean }[]).filter((c) => c.enabled).map((c) => ({ id: String(c.id).toLowerCase(), name: c.name })),
        categories: MAIN_CATEGORIES.map((m) => ({ id: m.id, name: m.en, subcategories: subcategoriesFor(m.id).map((s) => ({ id: s.id, name: s.en })) })),
        cancellationTiers: TIERS.map((t) => ({ id: t, freeCancellationHoursBefore: Number(tiers[t]?.cancelDeadlineHours) || null })),
        languages: LISTING_LANGUAGES, weekdays: DAYS, currency: 'XOF', timezone: 'Africa/Dakar (UTC)',
      }
    },
  },
  {
    name: 'list_companies', title: 'List businesses', scope: 'read',
    description: 'Businesses on Palmera with their id, city and how many listings they have. Use the id as companyId when creating a listing. Entries marked profileIncomplete are unfinished signups with no name; they cannot hold listings yet.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { query: { type: 'string', description: 'Filter by name (contains).' }, city: { type: 'string' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const db = adminDb()
      const [cos, exps] = await Promise.all([db.collection('companies').get(), db.collection('experiences').get()])
      const count: Record<string, { live: number; total: number }> = {}
      exps.docs.forEach((d) => { const e = d.data(); const k = String(e.companyId || ''); count[k] ||= { live: 0, total: 0 }; count[k].total++; if (e.status === 'published') count[k].live++ })
      const q = str(a.query).toLowerCase(), city = str(a.city).toLowerCase()
      return cos.docs.map((d) => ({ id: d.id, c: d.data() }))
        .filter(({ c }) => (!q || String(c.name || '').toLowerCase().includes(q)) && (!city || String(c.city || '').toLowerCase() === city))
        .map(({ id, c }) => ({ id, name: String(c.name || '').trim(), city: c.city || '', categories: c.categories ?? (c.category ? [c.category] : []), listings: count[id] ?? { live: 0, total: 0 }, hasLogo: !!c.logo,
          // A signup that never filled in its profile: no name, cannot hold listings yet.
          ...(String(c.name || '').trim() ? {} : { profileIncomplete: true }) }))
        .sort((x, y) => Number(!x.name) - Number(!y.name) || x.name.localeCompare(y.name))
    },
  },
  {
    name: 'create_company', title: 'Set up a business', scope: 'write',
    description: 'Set up a new business on Palmera on the partner\'s behalf. It starts inactive with no listings, so members see nothing until a listing is published. Give the contact person (contactName, and contactEmail if known: they will sign in with it) to create a new partner account, or sameOwnerAsCompanyId to add another business under a partner who already exists. Add the logo and photos with set_company_media, and the partner signs the agreement themselves. Set dryRun to true to validate without saving.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['name'], properties: {
      ...COMPANY_PROPS,
      contactName: { type: 'string', maxLength: 120, description: 'The owner or manager who will hold the account. Required for a new partner.' },
      contactEmail: { type: 'string', description: 'Their login email. Optional: it can be added later with set_contact_person. If this email already has a partner account, the business is added under that partner.' },
      contactPhone: { type: 'string', maxLength: 40 },
      contactRole: { type: 'string', maxLength: 120, description: 'e.g. Owner, Manager.' },
      sameOwnerAsCompanyId: { type: 'string', description: 'Add this business under the same partner account as an existing business (an id from list_companies). Do not combine with the contact fields.' },
      dryRun: { type: 'boolean', description: 'Validate and return what would be created, without saving.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (a, key) => {
      const by = `ai-connector:${key.name}`
      const company = pickCompanyArgs(a)
      const dryRun = a.dryRun === true
      const next = (id: string | null) => id ? `Finish the profile, add a logo and listings here: https://www.palmeraexp.com/admin/companies/${id}` : undefined
      if (a.sameOwnerAsCompanyId) {
        if (a.contactName || a.contactEmail) throw new ToolError('send either sameOwnerAsCompanyId or the contact fields, not both')
        const src = await adminDb().collection('companies').doc(idArg(a.sameOwnerAsCompanyId, 'sameOwnerAsCompanyId')).get()
        const providerId = str(src.data()?.providerId, 128)
        if (!src.exists || !providerId) throw new ToolError('that business was not found or has no owner account (call list_companies)')
        const r = await asTool(() => addCompany({ providerId, company, by, via: 'ai_connector', dryRun }))
        if (!r.saved) return { saved: false, dryRun: true, wouldCreate: r.company, underSameOwnerAs: src.data()?.name || src.id }
        await logAudit(key, 'create_company', a, { ok: true, summary: `Set up "${r.company.name}" under the owner of ${src.data()?.name || src.id}`, targetId: r.companyId ?? undefined })
        return { saved: true, companyId: r.companyId, name: r.company.name, next: next(r.companyId) }
      }
      // An email that already has a partner account: the new business goes
      // under that partner instead of being refused (Eric, Dec 4).
      const owner = a.contactEmail ? await asTool(() => partnerByEmail(a.contactEmail)) : null
      if (owner) {
        const r = await asTool(() => addCompany({ providerId: owner.uid, company, by, via: 'ai_connector', dryRun }))
        if (!r.saved) return { saved: false, dryRun: true, wouldCreate: r.company, underExistingPartner: owner.name }
        await logAudit(key, 'create_company', a, { ok: true, summary: `Set up "${r.company.name}" under the existing partner ${owner.name}`, targetId: r.companyId ?? undefined })
        return { saved: true, companyId: r.companyId, name: r.company.name, addedToExistingPartner: owner.name, next: next(r.companyId) }
      }
      const person = { fullName: a.contactName, email: a.contactEmail, primaryPhone: a.contactPhone, role: a.contactRole }
      const r = await asTool(() => createPartner({ person, company, by, via: 'ai_connector', dryRun }))
      if (!r.saved) return { saved: false, dryRun: true, wouldCreate: { business: r.company, contact: { name: r.person.fullName, hasLoginEmail: !!r.person.email } } }
      await logAudit(key, 'create_company', a, { ok: true, summary: `Set up "${r.company.name}" with a new partner account for ${r.person.fullName}`, targetId: r.companyId ?? undefined })
      return { saved: true, companyId: r.companyId, name: r.company.name, contact: r.person.fullName,
        login: r.person.email ? 'The partner chooses a password from “Forgot password” on the sign-in page, or an admin emails them the link from the business page.' : 'No login email yet. Add one on the business page so the partner can sign in.',
        next: next(r.companyId) }
    },
  },
  {
    name: 'update_company', title: 'Edit a business profile', scope: 'write',
    description: 'Change profile fields on a business. Send only the fields to change; everything else is kept. If the business has LIVE listings, members see the change at once: first show the user what will change and get their yes in the chat, then send confirmLive: true (the connection also needs "Allow live changes" switched on at /admin/ai). For the rest use set_company_media (logo and photos), set_contact_person (contact and login), set_commission and set_payout_details.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId'], properties: { companyId: { type: 'string', description: 'From list_companies.' }, ...COMPANY_PROPS, dryRun: { type: 'boolean' }, confirmLive: CONFIRM_LIVE } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      const companyId = idArg(a.companyId, 'companyId')
      const live = await adminDb().collection('experiences').where('companyId', '==', companyId).where('status', '==', 'published').limit(1).get()
      if (!live.empty) {
        needScope(key, 'publish', 'change a business that has live listings')
        needLiveConfirm(a, 'This business has live listings, so its profile', Object.keys(pickCompanyArgs(a)))
      }
      const r = await asTool(() => updateCompanyProfile({ companyId, patch: pickCompanyArgs(a), by: `ai-connector:${key.name}`, dryRun: a.dryRun === true }))
      if (!r.saved) return { saved: false, dryRun: true, wouldChange: r.changed, values: r.patch }
      await logAudit(key, 'update_company', a, { ok: true, summary: `Edited ${r.changed.join(', ')} on business ${r.patch.name || companyId}`, targetId: companyId })
      return { saved: true, companyId, changed: r.changed }
    },
  },
  {
    name: 'create_bill', title: 'Write a bill for a group', scope: 'write',
    description: 'Write a bill (a facture) a business sends to a group for a stay or an event, paid by card on the web or in the app. It is saved as a DRAFT and nothing is sent to anyone, but it comes back with its pay links in web.links: one for the whole bill, or one per person when several people pay. Give those links to the user to pass on (WhatsApp, SMS): whoever opens one pays with no app and no account, and it works until it is paid or the bill is cancelled. Give the people who pay (name, and phone with country code) and the lines. A line with "payer" set to one of those names is owed by that person; by link, a line without it is split equally between everyone. Prices are whole XOF. Read the result back to the user: the total, and the amount and link of each person. If web is empty, webNote says why. To collect in the app instead, use send_bill, which closes the links.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId', 'title', 'lines'], properties: { companyId: { type: 'string', description: 'From list_companies.' }, ...BILL_FIELDS } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (a, key) => {
      const { companyId, ...input } = a
      const b = await billTool(() => createBill({ companyId: idArg(companyId, 'companyId'), by: `ai-connector:${key.name}`, input }))
      await logAudit(key, 'create_bill', { companyId: b.companyId }, { ok: true, summary: `Draft bill ${b.number} for ${b.companyName}: ${b.total} XOF, ${b.lines.length} line(s), ${b.payers.length} paying`, targetId: b.id })
      return withPayLinks(b, `ai-connector:${key.name}`)
    },
  },
  {
    name: 'update_bill', title: 'Change a bill', scope: 'write',
    description: 'Change a bill nobody has paid on yet. Send only what changes; "payers" and "lines" each REPLACE the whole list, so read the bill first (get_bill) and send the full list back with its ids. Once someone has paid, a bill can no longer be changed. A draft comes back with its pay links in web.links, like create_bill: calling this with only billId makes the links of an older draft. People already on the bill keep the same link.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['billId'], properties: { billId: { type: 'string' }, ...BILL_FIELDS } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      const { billId, ...input } = a
      const b = await billTool(() => updateBill({ billId: idArg(billId, 'billId'), by: `ai-connector:${key.name}`, input }))
      await logAudit(key, 'update_bill', { billId: b.id }, { ok: true, summary: `Changed bill ${b.number}: now ${b.total} XOF`, targetId: b.id })
      return withPayLinks(b, `ai-connector:${key.name}`)
    },
  },
  {
    name: 'get_bill', title: 'Read a bill', scope: 'read',
    description: 'One bill in full: lines, the people paying, what each owes, what has been paid, and each pay link with its state (web.links). Or, with companyId instead of billId, every bill of that business.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { billId: { type: 'string' }, companyId: { type: 'string' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      if (a.billId) return billTool(() => getBill(idArg(a.billId, 'billId')))
      if (!a.companyId) throw new ToolError('send billId, or companyId to list a business\'s bills')
      const bills = await billTool(() => listBills(idArg(a.companyId, 'companyId')))
      return { count: bills.length, bills: bills.map((b) => ({ billId: b.id, number: b.number, title: b.title, status: b.status, total: b.total, paidTotal: b.paidTotal, payers: b.payers.length, dueDate: b.dueDate })) }
    },
  },
  {
    name: 'send_bill', title: 'Send or cancel a bill', scope: 'publish',
    description: 'Send a draft bill to the people on it IN THE APP (its web pay links stop working), or cancel a bill nobody has paid on. Sending notifies real people and asks them for money: show the user the total and what each person owes, get their yes in the chat, then call with confirm: true. A bill with a payment on it cannot be cancelled here.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['billId', 'action'], properties: { billId: { type: 'string' }, action: { type: 'string', enum: ['send', 'cancel'] }, confirm: { type: 'boolean', description: 'Send true only after the user approved this exact bill in the chat.' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    run: async (a, key) => {
      const billId = idArg(a.billId, 'billId')
      const action = a.action === 'cancel' ? 'cancel' : 'send'
      if (a.confirm !== true) { const b = await billTool(() => getBill(billId)); return { done: false, would: action, bill: { number: b.number, title: b.title, total: b.total, owed: b.owed, unassigned: b.unassigned }, next: 'Show this to the user. When they say yes, call again with confirm: true.' } }
      const b = await billTool(() => (action === 'send' ? sendBill : cancelBill)({ billId, by: `ai-connector:${key.name}` }))
      await logAudit(key, 'send_bill', { billId, action }, { ok: true, summary: `${action === 'send' ? 'Sent' : 'Cancelled'} bill ${b.number} (${b.total} XOF)`, targetId: billId })
      return { done: true, status: b.status, number: b.number }
    },
  },
  {
    name: 'create_upload_link', title: 'Make an upload link for files', scope: 'write',
    description: `Use this when the user has photos, logos or a PDF menu as FILES (attached to the chat or on their computer) and no link to them: a file attached to a chat cannot be passed to these tools. It makes a private Palmera page where the user drops the files. Give them the link, wait until they say the files are in, then call get_uploads with the uploadId to get a stored link for each file. Those stored links work in set_company_media, set_listing_media and set_listing_menu. Up to ${UPLOAD_MAX_FILES} files, 4 MB each; the link works for ${UPLOAD_LINK_HOURS} hours. The page attaches nothing by itself.`,
    inputSchema: { type: 'object', additionalProperties: false, properties: { note: { type: 'string', maxLength: 80, description: 'One short line shown on the page, saying what to add. For example: "Logos for the 15 businesses".' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (a, key) => {
      const r = await createUploadLink({ by: `ai-connector:${key.name}`, origin: 'https://www.palmeraexp.com', note: a.note ? str(a.note, 80) : '' })
      await logAudit(key, 'create_upload_link', {}, { ok: true, summary: 'Made an upload link', targetId: r.uploadId })
      return { link: r.url, uploadId: r.uploadId, expiresAt: r.expiresAt, next: 'Give the user the link. When they say the files are in, call get_uploads with this uploadId.' }
    },
  },
  {
    name: 'get_uploads', title: 'Read the files added on an upload link', scope: 'read',
    description: 'The files the user dropped on an upload link, each with its stored link, its kind (image or pdf) and the file name it had. Match files to businesses or listings by name and ask the user when a name does not make it clear. Use the stored links in set_company_media, set_listing_media or set_listing_menu.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['uploadId'], properties: { uploadId: { type: 'string', description: 'From create_upload_link.' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      try { const r = await uploadsById(str(a.uploadId, 40)); return { count: r.files.length, files: r.files, linkStillOpen: r.linkStillOpen, ...(r.files.length ? {} : { note: 'Nothing has been added yet.' }) } }
      catch (e) { if (e instanceof UploadError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'set_company_media', title: 'Set a business\'s logo and photos', scope: 'write',
    description: `Set a business's logo, its cover photo, or add photos to its gallery, from links. Each link is copied into Palmera's storage (JPEG, PNG or WebP, up to 15 MB; a square logo on a transparent PNG looks best). The gallery holds ${COMPANY_GALLERY_MAX} photos. A link already stored by Palmera (from get_partner_form, for example) is reused without copying. The link must open the image file itself, not a page showing it; a file the user only attached to the chat has no link: use create_upload_link for those. If the business has LIVE listings, members see the change at once: show the user what will change, get their yes, then send confirmLive: true.`,
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId'], properties: {
      companyId: { type: 'string', description: 'From list_companies.' },
      logoUrl: { type: 'string', description: 'https link to the logo image.' },
      coverPhotoUrl: { type: 'string', description: 'https link to the wide photo shown at the top of the business card.' },
      addPhotoUrls: { type: 'array', maxItems: 6, items: { type: 'string' }, description: 'Photos to add to the end of the business gallery.' },
      dryRun: { type: 'boolean' }, confirmLive: CONFIRM_LIVE } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    run: async (a, key) => {
      const companyId = idArg(a.companyId, 'companyId')
      const logo = a.logoUrl ? str(a.logoUrl, 2000) : ''
      const cover = a.coverPhotoUrl ? str(a.coverPhotoUrl, 2000) : ''
      const adds = (Array.isArray(a.addPhotoUrls) ? a.addPhotoUrls : []).map((u) => str(u, 2000)).filter(Boolean).slice(0, 6)
      if (!logo && !cover && !adds.length) throw new ToolError('nothing to change: send logoUrl, coverPhotoUrl or addPhotoUrls')
      const db = adminDb()
      const snap = await db.collection('companies').doc(companyId).get()
      if (!snap.exists) throw new ToolError('that business does not exist (list_companies shows the ids)')
      const c = snap.data() ?? {}
      const what = [logo && 'logo', cover && 'cover photo', adds.length && `${adds.length} gallery photo(s)`].filter(Boolean) as string[]
      const live = await db.collection('experiences').where('companyId', '==', companyId).where('status', '==', 'published').limit(1).get()
      if (!live.empty) {
        needScope(key, 'publish', 'change the photos of a business that has live listings')
        needLiveConfirm(a, 'This business has live listings, so its card', what)
      }
      if (a.dryRun === true) return { saved: false, dryRun: true, would: { setLogo: logo || null, setCover: cover || null, addToGallery: adds } }
      const owner = String(c.providerId || '')
      const links = [...(logo ? [logo] : []), ...(cover ? [cover] : []), ...adds]
      const results = await Promise.allSettled(links.map((u) => importPhoto(u, owner)))
      const failed: { url: string; why: string }[] = []
      const got = (i: number) => {
        const r = results[i]
        if (r.status === 'fulfilled') return r.value
        failed.push({ url: links[i], why: r.reason instanceof MediaError ? r.reason.message : 'could not be copied' })
        return null
      }
      let i = 0
      const newLogo = logo ? got(i++) : null
      const newCover = cover ? got(i++) : null
      const added = adds.map(() => got(i++)).filter((u): u is string => !!u)
      const before: string[] = Array.isArray(c.gallery) ? c.gallery : []
      const gallery = [...before, ...added.filter((u) => !before.includes(u))]
      if (!newLogo && !newCover && !added.length) throw new ToolError(`Nothing was changed: ${failed.map((f) => `${f.url}: ${f.why}`).join('; ')}`)
      const r = await asTool(() => setCompanyMedia({ companyId, by: `ai-connector:${key.name}`, ...(newLogo ? { logo: newLogo } : {}), ...(newCover ? { heroPhoto: newCover } : {}), ...(added.length ? { gallery } : {}) }))
      await logAudit(key, 'set_company_media', { companyId, logo: !!newLogo, cover: !!newCover, added: added.length }, { ok: true, summary: `Photos on business ${c.name || companyId}: ${[newLogo && 'logo set', newCover && 'cover set', added.length && `${added.length} added to gallery`].filter(Boolean).join(', ')}`, targetId: companyId })
      return { saved: true, companyId, logo: r.logo, coverPhoto: r.heroPhoto, gallery: r.gallery, notCopied: failed, ...(gallery.length > COMPANY_GALLERY_MAX ? { leftOutBecauseGalleryIsFull: gallery.length - COMPANY_GALLERY_MAX } : {}) }
    },
  },
  {
    name: 'get_partner_form', title: 'Read a business\'s partner form', scope: 'read',
    description: 'The answers a business gave in the partner form Palmera sent it: booking WhatsApp, what it offers with prices, check-in and check-out, extra guest prices per night, cancellation terms, notes, and how many photos it sent (they are in the company photo library). Use it to build that business\'s listings without asking the same questions again. Returns status "none" when no form was sent.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId'], properties: { companyId: { type: 'string', description: 'From list_companies.' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const f = await asTool(() => intakeForCompany(idArg(a.companyId, 'companyId')))
      if (!f) return { status: 'none', note: 'No partner form has been sent to this business. create_partner_form_link makes one.' }
      return { status: f.status === 'submitted' ? 'received' : 'not sent back yet', receivedAt: f.submittedAt, company: f.company, answers: f.answers,
        logo: f.files.logo, photos: f.files.photos, photoCount: f.files.photos.length }
    },
  },
  {
    name: 'create_partner_form_link', title: 'Make a partner form link', scope: 'write',
    description: 'Make the link to the partner form for one business, to send by WhatsApp. The business fills it in on its phone with no login. The link is shown only in this answer; making a new one stops an earlier link that was not sent back. It works for 60 days.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId'], properties: { companyId: { type: 'string', description: 'From list_companies.' }, language: { type: 'string', enum: ['fr', 'en'], description: 'Language the form opens in. Default fr.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (a, key) => {
      const companyId = idArg(a.companyId, 'companyId')
      const r = await asTool(() => createIntakeLink({ companyId, by: `ai-connector:${key.name}`, origin: 'https://www.palmeraexp.com', lang: a.language === 'en' ? 'en' : 'fr' }))
      await logAudit(key, 'create_partner_form_link', { companyId }, { ok: true, summary: 'Made a partner form link', targetId: companyId })
      return { link: r.url, expiresAt: r.expiresAt, note: 'Send this link to the business. Read the answers later with get_partner_form.' }
    },
  },
  {
    name: 'list_listings', title: 'List listings', scope: 'read',
    description: 'Listings with status, price and what each still needs before it can be published. Filter by business, status, city or title.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      companyId: { type: 'string' }, status: { type: 'string', enum: ['draft', 'published', 'unpublished', 'archived', 'pending_review'] },
      city: { type: 'string' }, query: { type: 'string', description: 'Filter by title (contains).' }, limit: { type: 'integer', minimum: 1, maximum: 200, default: 100 } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const snap = await adminDb().collection('experiences').get()
      const q = str(a.query).toLowerCase(), city = str(a.city).toLowerCase(), co = str(a.companyId, 128), st = str(a.status)
      const lim = Math.min(200, Math.max(1, Number(a.limit) || 100))
      const rows = snap.docs.map((d) => ({ id: d.id, e: d.data() }))
        .filter(({ e }) => (!co || e.companyId === co) && (!st || e.status === st) && (!city || String(e.city || '').toLowerCase() === city) && (!q || String(e.title || '').toLowerCase().includes(q)))
        .map(({ id, e }) => listingRow(id, e)).sort((x, y) => x.title.localeCompare(y.title))
      return { count: rows.length, listings: rows.slice(0, lim) }
    },
  },
  {
    name: 'get_listing', title: 'Get a listing', scope: 'read',
    description: 'One listing in full, in the same field names create_listing and update_listing take, plus its status and what it still needs before publishing.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['listingId'], properties: { listingId: { type: 'string' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const id = idArg(a.listingId, 'listingId')
      const { e, options } = await loadListing(id)
      return { ...listingRow(id, e), fields: inputFromExisting(e as Partial<Experience>, options), photos: { main: e.img || null, gallery: Array.isArray(e.gallery) ? e.gallery : [], ...(e.webPhoto || e.webPhotoPhone ? { website: { desktop: e.webPhoto || null, phone: e.webPhotoPhone || null } } : {}) }, menu: e.menuUrl ? { url: String(e.menuUrl), type: e.menuType === 'pdf' ? 'pdf' : 'image' } : null, canHaveMenu: takesMenu(e), onWebsite: e.webCheckout === true, updatedAt: iso(e.updatedAt), createdVia: e.createdVia ?? 'dashboard' }
    },
  },
  {
    name: 'create_listing', title: 'Create a draft listing', scope: 'write',
    description: 'Create a new listing for a business. It is always saved as a DRAFT: members do not see it until someone adds photos in the dashboard and it is published. Set dryRun to true to validate and preview without saving. Prices are whole XOF. Times are Dakar time.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId', 'title', 'mainCategory'],
      properties: { companyId: { type: 'string', description: 'From list_companies.' }, ...LISTING_PROPS, dryRun: { type: 'boolean', description: 'Validate and return the listing that would be created, without saving.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    run: async (a, key) => {
      const companyId = idArg(a.companyId, 'companyId')
      const refs = await refsFor(companyId)
      if (!refs.company.providerId) throw new ToolError('this business has no owner account yet, so it cannot hold listings')
      if (!refs.company.name.trim()) throw new ToolError('this business has not finished its profile (it has no name yet), so it cannot hold listings. Pick another business from list_companies, or finish its profile in the dashboard first.')
      const input = pickListing(a)
      // A short Maps link hides its coordinates behind a redirect: follow it.
      if (input.mapsLink && !input.pin && !parseMapsLink(input.mapsLink)) input.pin = await resolveMapsLink(input.mapsLink)
      const built = buildListing(input, refs)
      if (!built.ok) throw new ToolError(`The listing was not saved. Fix these and call again:\n- ${built.problems.join('\n- ')}`)
      const preview = { ...built.data, status: 'draft', eventDate: iso(built.data.eventDate), eventEnd: iso(built.data.eventEnd), options: (built.groups ?? []).flatMap((g) => g.options.map((o) => ({ group: g.name, name: o.name, price: o.price }))) }
      if (a.dryRun === true) return { saved: false, dryRun: true, wouldCreate: preview, stillNeededToPublish: publishBlockers({ ...built.data, img: '' }) }
      const db = adminDb()
      const ref = db.collection('experiences').doc()
      await ref.set({
        ...built.data, img: '', gallery: [], menuUrl: null, menuType: null, tag: null,
        status: 'draft', active: false, rating: 0, reviews: 0,
        needsReview: ['photos', ...(!built.data.mapsLink ? ['coords'] : [])],
        createdVia: 'ai_connector', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      })
      if (built.groups?.length) await writeOptions(ref, built.groups)
      await logAudit(key, 'create_listing', a, { ok: true, summary: `Created draft "${built.data.title}" for ${refs.company.name}`, targetId: ref.id })
      return { saved: true, listingId: ref.id, status: 'draft', title: built.data.title, company: refs.company.name,
        stillNeededToPublish: publishBlockers({ ...built.data, img: '' }),
        next: `Add photos and review it in the dashboard: https://www.palmeraexp.com/admin/companies/${companyId}` }
    },
  },
  {
    name: 'update_listing', title: 'Edit a listing', scope: 'write',
    description: 'Change fields on an existing listing. Send only the fields to change; everything else is kept. Sending optionGroups replaces all choices and extras. A listing that is LIVE changes for members at once: first show the user what will change and get their yes in the chat, then send confirmLive: true (the connection also needs "Allow live changes" switched on at /admin/ai). Photos are changed with set_listing_media.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['listingId'],
      properties: { listingId: { type: 'string' }, ...LISTING_PROPS, dryRun: { type: 'boolean' }, confirmLive: CONFIRM_LIVE } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      const id = idArg(a.listingId, 'listingId')
      const { ref, e, options } = await loadListing(id)
      if (e.status === 'published') needScope(key, 'publish', 'change a listing that is live')
      if (e.status === 'archived') throw new ToolError('archived listings cannot be edited')
      const patch = pickListing(a)
      if (Object.keys(patch).length === 0) throw new ToolError('nothing to change: send at least one listing field')
      if (e.status === 'published') needLiveConfirm(a, `"${e.title}"`, Object.keys(patch))
      const merged: ListingInput = { ...inputFromExisting(e as Partial<Experience>, options), ...patch }
      // Switching between a dated event and weekly hours: the one given wins.
      if ('event' in patch && patch.event) merged.hours = null
      if ('hours' in patch && patch.hours) merged.event = null
      const touchesOptions = 'optionGroups' in patch
      if (!touchesOptions) delete merged.optionGroups
      // A new link replaces the old pin: its own coordinates (or the ones
      // behind a short link) take over, unless a pin came with it.
      if ('mapsLink' in patch && !('pin' in patch)) merged.pin = patch.mapsLink && !parseMapsLink(patch.mapsLink) ? await resolveMapsLink(patch.mapsLink) : null
      const refs = await refsFor(String(e.companyId))
      const built = buildListing(merged, refs, { optionGroups: e.optionGroups ?? [], hasPaidOption: options.some((o) => optionHasPrice(o)), customNotes: e.cancellationPolicy?.customNotes ?? null })
      if (!built.ok) throw new ToolError(`Nothing was changed. Fix these and call again:\n- ${built.problems.join('\n- ')}`)
      const changed = Object.keys(patch)
      if (a.dryRun === true) return { saved: false, dryRun: true, wouldChange: changed, result: { ...built.data, eventDate: iso(built.data.eventDate), eventEnd: iso(built.data.eventEnd) } }
      // providerId / companyId are immutable anchors; status and photos are not touched here.
      const { providerId: _p, companyId: _c, ...data } = built.data; void _p; void _c
      await ref.set({ ...data, needsReview: [...(!e.img ? ['photos'] : []), ...(!data.mapsLink ? ['coords'] : [])], updatedAt: FieldValue.serverTimestamp() }, { merge: true })
      // merge:true keeps stale weekly hours when the listing became a dated event or a stay — clear them.
      if (!('availability' in data)) await ref.update({ availability: FieldValue.delete(), closedDays: FieldValue.delete() })
      if (touchesOptions) await writeOptions(ref, built.groups ?? [])
      await logAudit(key, 'update_listing', a, { ok: true, summary: `Edited ${changed.join(', ')} on "${data.title}" (${e.status})`, targetId: id })
      return { saved: true, listingId: id, status: e.status, changed, stillNeededToPublish: publishBlockers({ ...e, ...data } as Partial<Experience>) }
    },
  },
  {
    name: 'find_place', title: 'Find a place on the map', scope: 'read',
    description: 'Look a venue up on OpenStreetMap by name and area and get up to five candidates with coordinates. Show the candidates to the user and let them pick: small venues are often missing or misplaced, and a wrong pin sends guests to the wrong street. Pass the chosen one to create_listing or update_listing as pin. If nothing fits, the pin can be placed by hand in the dashboard editor ("Place it on a map").',
    inputSchema: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string', maxLength: 200, description: 'Name plus neighbourhood and city, for example "Copacabana Surf Village Virage Dakar".' }, language: { type: 'string', enum: ['fr', 'en'] } } },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: async (a) => {
      const places = await findPlace(str(a.query, 200), { lat: 14.7167, lng: -17.4677 }, a.language === 'en' ? 'en' : 'fr')
      return { count: places.length, places: places.map((p) => ({ name: p.name, pin: { lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)) } })), ...(places.length ? {} : { note: 'Nothing found. Try a shorter name or the street, or place the pin by hand in the dashboard editor.' }) }
    },
  },
  {
    name: 'find_photos_on_page', title: 'Find the photos on a web page', scope: 'read',
    description: 'Give a web page (a business\'s website, a booking page) and get back the addresses of the photos on it, share image first. Nothing is saved: pick the ones to use and pass them to set_listing_media. Pages that need a login, Instagram included, usually return nothing; ask the user for the photo files or direct photo links instead.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['url'], properties: { url: { type: 'string', description: 'An https web page address.' } } },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: async (a) => {
      try {
        const r = await photosOnPage(str(a.url, 2000))
        return { page: r.page, count: r.photos.length, photos: r.photos, ...(r.photos.length ? {} : { note: 'No photos could be read from that page. It may need a login or build its content in the browser.' }) }
      } catch (e) { if (e instanceof MediaError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'set_listing_media', title: 'Set a listing\'s photos', scope: 'write',
    description: 'Set the main photo, add gallery photos from links, reorder the gallery or remove photos. Photos given as links are copied into Palmera\'s storage (JPEG, PNG or WebP, up to 15 MB each, at most 6 new links per call). The gallery holds 12 items. Links already stored by Palmera (from get_listing or get_partner_form) are used as they are. Videos cannot be added from a link: upload them in the dashboard. A LIVE listing needs the user\'s yes in the chat and confirmLive: true.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['listingId'], properties: {
      listingId: { type: 'string' },
      mainPhotoUrl: { type: 'string', description: 'The photo guests see first. The current main photo, if any, moves to the front of the gallery.' },
      addPhotoUrls: { type: 'array', maxItems: 6, items: { type: 'string' }, description: 'Photos to add to the end of the gallery.' },
      galleryOrder: { type: 'array', maxItems: 12, items: { type: 'string' }, description: 'The whole gallery in the order guests should see it, using the stored links from get_listing. A stored photo left out of this list is removed from the gallery.' },
      dryRun: { type: 'boolean' }, confirmLive: CONFIRM_LIVE } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    run: async (a, key) => {
      const id = idArg(a.listingId, 'listingId')
      const { ref, e } = await loadListing(id)
      if (e.status === 'archived') throw new ToolError('archived listings cannot be edited')
      const main = a.mainPhotoUrl ? str(a.mainPhotoUrl, 2000) : ''
      const adds = (Array.isArray(a.addPhotoUrls) ? a.addPhotoUrls : []).map((u) => str(u, 2000)).filter(Boolean).slice(0, 6)
      const order = Array.isArray(a.galleryOrder) ? a.galleryOrder.map((u) => str(u, 2000)).filter(Boolean) : null
      if (!main && !adds.length && !order) throw new ToolError('nothing to change: send mainPhotoUrl, addPhotoUrls or galleryOrder')
      if (e.status === 'published') {
        needScope(key, 'publish', 'change the photos of a listing that is live')
        needLiveConfirm(a, `"${e.title}"`, [main && 'main photo', adds.length && `${adds.length} new photo(s)`, order && 'gallery order'].filter(Boolean) as string[])
      }
      const stored: string[] = Array.isArray(e.gallery) ? e.gallery : []
      if (order) {
        const unknown = order.filter((u) => !stored.includes(u))
        if (unknown.length) throw new ToolError(`galleryOrder may only contain photos already in this listing's gallery (get_listing shows them). Not in it: ${unknown.slice(0, 3).join(', ')}. Add new photos with addPhotoUrls.`)
      }
      if (a.dryRun === true) return { saved: false, dryRun: true, would: { setMain: main || null, add: adds, galleryAfterOrder: order ?? stored } }

      // Copy every outside link in. A link that fails is reported, the rest still save.
      const owner = String(e.providerId || '')
      const results = await Promise.allSettled([...(main ? [main] : []), ...adds].map((u) => importPhoto(u, owner)))
      const failed: { url: string; why: string }[] = []
      const urlOf = (i: number, from: string) => {
        const r = results[i]
        if (r.status === 'fulfilled') return r.value
        failed.push({ url: from, why: r.reason instanceof MediaError ? r.reason.message : 'could not be copied' })
        return null
      }
      const newMain = main ? urlOf(0, main) : null
      const added = adds.map((u, i) => urlOf(i + (main ? 1 : 0), u)).filter((u): u is string => !!u)

      let gallery = order ?? stored
      let img: string = e.img || ''
      if (newMain && newMain !== img) {
        gallery = gallery.filter((u) => u !== newMain)
        if (img && !gallery.includes(img)) gallery = [img, ...gallery]
        img = newMain
      }
      gallery = [...gallery, ...added.filter((u) => !gallery.includes(u) && u !== img)]
      const dropped = gallery.slice(12)
      gallery = gallery.slice(0, 12)
      const changedSomething = img !== (e.img || '') || JSON.stringify(gallery) !== JSON.stringify(stored)
      if (changedSomething) {
        await ref.update({ img, gallery, needsReview: [...(!img ? ['photos'] : []), ...(!e.mapsLink ? ['coords'] : [])], updatedAt: FieldValue.serverTimestamp() })
        await logAudit(key, 'set_listing_media', { listingId: id, main: !!newMain, added: added.length, reordered: !!order }, { ok: true, summary: `Photos on "${e.title}" (${e.status}): ${[newMain && 'main photo set', added.length && `${added.length} added`, order && 'gallery reordered'].filter(Boolean).join(', ') || 'no change'}`, targetId: id })
      }
      return { saved: changedSomething, listingId: id, main: img || null, gallery, notCopied: failed, ...(dropped.length ? { leftOutBecauseGalleryIsFull: dropped.length } : {}),
        stillNeededToPublish: publishBlockers({ ...e, img } as Partial<Experience>), usedStoredLinks: [main, ...adds].filter((u) => u && isOwnMedia(u)).length }
    },
  },
  {
    name: 'set_listing_menu', title: 'Set a listing\'s menu', scope: 'write',
    description: 'Attach a menu (food, drinks, bottles) to one listing or to several at once, from a link to a PDF or an image, or take the menu off. The file is copied into Palmera\'s storage (PDF, JPEG, PNG or WebP, up to 10 MB). The link must be the file itself, not a web page that shows it. A listing holds ONE menu and a new one replaces the old one, so a venue with separate food and drinks menus needs them as a single file: say so to the user rather than choosing one. The app shows its Menu button on dining and nightlife listings only (restaurants, cafés, brunch, beach clubs, nightclubs, lounges, parties); get_listing says canHaveMenu, and any other listing is refused. Changing a live listing needs the publish permission and confirmLive.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['listingIds'], properties: {
      listingIds: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string' }, description: 'The listings that get this menu, for example every listing of one venue.' },
      menuUrl: { type: 'string', description: 'https link to the PDF or image. A menu link already stored by Palmera (menu.url from get_listing) is reused without copying, which is how to give one listing\'s menu to another.' },
      remove: { type: 'boolean', description: 'Send true, without menuUrl, to take every menu off these listings.' },
      label: { type: 'string', maxLength: 40, description: 'The menu\'s name when a listing has more than one, for example "Food" or "Drinks".' },
      add: { type: 'boolean', description: 'Send true to ADD this menu beside the ones the listing has (up to 4), instead of replacing them. Today\'s apps show only the first menu until they are updated.' },
      dryRun: { type: 'boolean' }, confirmLive: CONFIRM_LIVE } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    run: async (a, key) => {
      const ids = [...new Set((Array.isArray(a.listingIds) ? a.listingIds : []).map((v) => idArg(v, 'listingIds')))]
      if (!ids.length) throw new ToolError('listingIds is required (ids from list_listings)')
      if (ids.length > 20) throw new ToolError('at most 20 listings per call')
      const link = a.menuUrl ? str(a.menuUrl, 2000) : ''
      const remove = a.remove === true
      if (remove === !!link) throw new ToolError('send either menuUrl (to set the menu) or remove: true (to take it off), not both and not neither')
      const loaded = await Promise.all(ids.map(async (id) => ({ id, ...(await loadListing(id)) })))
      const archived = loaded.filter((l) => l.e.status === 'archived')
      if (archived.length) throw new ToolError(`archived listings cannot be edited: ${archived.map((l) => `"${l.e.title}"`).join(', ')}. Nothing was changed.`)
      if (!remove) {
        const noButton = loaded.filter((l) => !takesMenu(l.e))
        if (noButton.length) throw new ToolError(`The app shows no Menu button on ${noButton.map((l) => `"${l.e.title}" (filed under ${categoryLabel(isMainCategoryId(l.e.mainCategory) ? l.e.mainCategory : null, l.e.subcategory)})`).join(', ')}, so a menu there would never be seen. Nothing was changed. The Menu button is on dining and nightlife listings only; leave these out, or tell the user the app would need to add the button for that category first.`)
      }
      const live = loaded.filter((l) => l.e.status === 'published')
      if (live.length) {
        needScope(key, 'publish', 'change the menu of a listing that is live')
        needLiveConfirm(a, live.map((l) => `"${l.e.title}"`).join(', '), [remove ? 'menu removed' : 'menu set or replaced'])
      }
      const rows = loaded.map((l) => ({ listingId: l.id, title: String(l.e.title || ''), status: String(l.e.status || 'draft'), hadMenu: !!l.e.menuUrl }))
      if (a.dryRun === true) return { saved: false, dryRun: true, would: remove ? 'remove the menu' : `set the menu from ${link}`, listings: rows }

      let menu: { url: string; kind: 'pdf' | 'image' } | null = null
      if (!remove) {
        // One copy, shared by every listing in the call.
        try { menu = await importMenu(link, String(loaded[0].e.providerId || ''), loaded[0].id) }
        catch (e) { if (e instanceof MediaError) throw new ToolError(`${e.message} Nothing was changed.`); throw e }
      }
      const batch = adminDb().batch()
      const label = a.label ? str(a.label, 40) : ''
      for (const l of loaded) {
        const had = (Array.isArray(l.e.menus) && l.e.menus.length ? l.e.menus : l.e.menuUrl ? [{ label: '', url: String(l.e.menuUrl), type: l.e.menuType === 'pdf' ? 'pdf' : 'image' }] : []) as { label: string; url: string; type: 'pdf' | 'image' }[]
        const mine = menu ? [{ label, url: menu.url, type: menu.kind }] : []
        const menus = (menu && a.add === true ? [...had.filter((m) => m.url !== menu!.url), ...mine] : mine).slice(0, 4)
        batch.update(l.ref, { menus, menuUrl: menus[0]?.url ?? null, menuType: menus[0]?.type ?? null, updatedAt: FieldValue.serverTimestamp() })
      }
      await batch.commit()
      await Promise.all(loaded.map((l) => logAudit(key, 'set_listing_menu', { listingId: l.id, remove, from: remove ? null : link }, { ok: true, summary: `Menu ${remove ? 'removed from' : (l.e.menuUrl ? 'replaced on' : 'added to')} "${l.e.title}" (${l.e.status})`, targetId: l.id })))
      return { saved: true, menu: menu ? { url: menu.url, type: menu.kind } : null, listings: rows.map(({ hadMenu, ...r }) => ({ ...r, change: remove ? (hadMenu ? 'removed' : 'had none') : (hadMenu ? 'replaced' : 'added') })) }
    },
  },
  {
    name: 'delete_listing', title: 'Delete a listing', scope: 'publish',
    description: 'Delete a listing for good, with its options. Only a listing that is not live and has no bookings can be deleted: unpublish a live one first with set_listing_status, and a listing that was ever booked stays (unpublished, members do not see it). This cannot be undone. First call without confirm to see what would be deleted, show the user the title and get their yes in the chat, then call again with confirm: true.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['listingId'], properties: { listingId: { type: 'string' }, confirm: { type: 'boolean', description: 'Send true only after the user has approved deleting this exact listing in the chat.' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      const listingId = idArg(a.listingId, 'listingId')
      const r = await asTool(() => deleteListing({ listingId, by: `ai-connector:${key.name}`, dryRun: a.confirm !== true }))
      if (!r.deleted) return { deleted: false, wouldDelete: { listingId, title: r.title }, next: 'Show the user this title and ask them to approve. When they say yes, call again with confirm: true.' }
      await logAudit(key, 'delete_listing', { listingId }, { ok: true, summary: `Deleted listing "${r.title}"`, targetId: listingId })
      return { deleted: true, listingId, title: r.title }
    },
  },
  {
    name: 'set_listing_status', title: 'Publish or unpublish a listing', scope: 'publish',
    description: 'Publish a listing (members see it in the app at once), unpublish it, or move it back to draft. Publishing is refused until the listing has a main photo, a Google Maps link, a cancellation policy and, when paid, a price. Confirm with the user before publishing.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['listingId', 'status'], properties: { listingId: { type: 'string' }, status: { type: 'string', enum: ['published', 'unpublished', 'draft'] }, confirmLive: CONFIRM_LIVE } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      const id = idArg(a.listingId, 'listingId')
      const status = str(a.status)
      if (!['published', 'unpublished', 'draft'].includes(status)) throw new ToolError('status must be published, unpublished or draft')
      const { ref, e } = await loadListing(id)
      if (e.status === 'archived') throw new ToolError('archived listings cannot change status')
      if (status === 'published') {
        const missing = publishBlockers(e as Partial<Experience>)
        if (missing.length) throw new ToolError(`"${e.title}" cannot be published yet. Missing: ${missing.join(', ')}.`)
      }
      // A business's own assistant publishes only after the person said yes (Dec 21 #56).
      if (key.companyId && (status === 'published' || e.status === 'published')) needLiveConfirm(a, `"${e.title}"`, [`${e.status} → ${status}`])
      await ref.update({ status, active: status === 'published', updatedAt: FieldValue.serverTimestamp() })
      await logAudit(key, 'set_listing_status', a, { ok: true, summary: `"${e.title}": ${e.status} → ${status}`, targetId: id })
      return { saved: true, listingId: id, title: e.title, from: e.status, status }
    },
  },
  {
    name: 'get_featured', title: 'Featured tonight', scope: 'read',
    description: 'The listing featured at the top of the app in each city ("Featured tonight").',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true },
    run: async () => {
      const db = adminDb()
      const snap = await db.collection('config').doc('featured').get()
      const byCity = (snap.data()?.byCity ?? {}) as Record<string, { experienceId?: string }>
      const ids = [...new Set(Object.values(byCity).map((v) => v?.experienceId).filter(Boolean))] as string[]
      const docs = ids.length ? await db.getAll(...ids.map((i) => db.collection('experiences').doc(i))) : []
      const title = new Map(docs.map((d) => [d.id, d.exists ? `${d.data()?.title} (${d.data()?.status})` : 'deleted listing']))
      return Object.entries(byCity).map(([city, v]) => ({ city, listingId: v?.experienceId ?? null, listing: v?.experienceId ? title.get(v.experienceId) : null }))
    },
  },
  {
    name: 'set_featured', title: 'Set Featured tonight', scope: 'publish',
    description: 'Choose the listing featured at the top of the app for a city, or clear it (listingId null) so the app falls back to its own pick. The listing must be published and in that city. Members see the change at once.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['city', 'listingId'], properties: { city: { type: 'string', description: 'Enabled market id, lowercase, or "all" for all of Senegal (what a member sees with no city chosen).' }, listingId: { type: ['string', 'null'] } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      const db = adminDb()
      const city = str(a.city, 60).toLowerCase()
      const markets = await db.collection('config').doc('markets').get()
      const enabled = ((markets.data()?.cities ?? []) as { id: string; enabled?: boolean }[]).filter((c) => c.enabled).map((c) => String(c.id).toLowerCase())
      enabled.push('all')
      if (!enabled.includes(city)) throw new ToolError(`city "${city}" is not an enabled market: ${enabled.join(', ')}`)
      const ref = db.collection('config').doc('featured')
      if (a.listingId === null) {
        await ref.set({ byCity: { [city]: FieldValue.delete() }, updatedAt: FieldValue.serverTimestamp(), updatedByEmail: `ai-connector:${key.name}` }, { merge: true })
        await logAudit(key, 'set_featured', a, { ok: true, summary: `Cleared Featured tonight for ${city}` })
        return { saved: true, city, listingId: null }
      }
      const id = idArg(a.listingId, 'listingId')
      const { e } = await loadListing(id)
      if (e.status !== 'published') throw new ToolError(`"${e.title}" is ${e.status}; only a published listing can be featured`)
      if (city !== 'all' && String(e.city || '').toLowerCase() !== city) throw new ToolError(`"${e.title}" is in ${e.city}, not ${city}`)
      await ref.set({ byCity: { [city]: { experienceId: id } }, updatedAt: FieldValue.serverTimestamp(), updatedByEmail: `ai-connector:${key.name}` }, { merge: true })
      await logAudit(key, 'set_featured', a, { ok: true, summary: `Featured tonight in ${city}: "${e.title}"`, targetId: id })
      return { saved: true, city, listingId: id, title: e.title }
    },
  },
  {
    name: 'set_listing_switches', title: 'Listing switches (people going, order at the event, recurring)', scope: 'publish',
    description: 'Palmera-only switches on one listing. hideGoingCount true: the app hides the total number of people going and shows only the member\'s own friends who are going; false shows the total again. orderAtEvent true: guests with a booking can buy more options and extras during the event from an Order button. Give only the switch you want to change. Members see it once the apps read these fields.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['listingId'], properties: { listingId: { type: 'string' }, hideGoingCount: { type: 'boolean' }, orderAtEvent: { type: 'boolean' }, allowRecurring: { type: 'boolean', description: 'Guests may make a booking repeat (every week, every month…). Never on a one-off event.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    run: async (a, key) => {
      const id = idArg(a.listingId, 'listingId')
      const patch: Record<string, boolean> = {}
      if (typeof a.hideGoingCount === 'boolean') patch.hideGoingCount = a.hideGoingCount
      if (typeof a.orderAtEvent === 'boolean') patch.orderAtEvent = a.orderAtEvent
      if (typeof a.allowRecurring === 'boolean') patch.allowRecurring = a.allowRecurring
      if (!Object.keys(patch).length) throw new ToolError('give hideGoingCount, orderAtEvent and/or allowRecurring (true or false)')
      const ref = adminDb().collection('experiences').doc(id)
      const snap = await ref.get()
      if (!snap.exists) throw new ToolError('that listing does not exist')
      if (patch.allowRecurring && snap.data()?.scheduleType === 'one_time') throw new ToolError('a one-off event cannot be booked as a recurring booking')
      await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() })
      await logAudit(key, 'set_listing_switches', a, { ok: true, summary: `"${snap.data()?.title}": ${Object.entries(patch).map(([k, v]) => `${k} ${v ? 'on' : 'off'}`).join(', ')}`, targetId: id })
      return { saved: true, listingId: id, title: snap.data()?.title ?? '', ...patch }
    },
  },
  {
    name: 'get_partner_contract', title: 'A partner\'s contract', scope: 'read',
    description: 'The agreement one partner will sign (or has signed): whether it is the standard text or a copy changed for them, whether it is signed, and every section with its number, title and paragraphs in English and French. Give companyId or providerId. Use this before edit_partner_contract.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { companyId: { type: 'string' }, providerId: { type: 'string' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      try {
        const uid = await contractPartner(a)
        const st = await contractState(uid)
        const pair = st.signedContent ?? st.custom?.content ?? standardContract()
        return {
          providerId: uid, partner: st.partnerName, signed: st.signed ? st.signed.signedAt : null,
          text: st.signed ? (st.signedContent ? 'their own copy (signed)' : 'the standard agreement (signed)') : st.custom ? 'their own copy (not signed yet)' : 'the standard agreement',
          canEdit: !st.signed,
          sections: pair.en.sections.map((sec, i) => ({ number: i + 1, changedFromStandard: sec.origin === null ? 'added for this partner' : undefined, en: { title: sec.heading, paragraphs: sec.blocks.map(blockOut) }, fr: pair.fr.sections[i] ? { title: pair.fr.sections[i].heading, paragraphs: pair.fr.sections[i].blocks.map(blockOut) } : null })),
        }
      } catch (e) { if (e instanceof ContractError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'edit_partner_contract', title: 'Edit a partner\'s unsigned contract', scope: 'publish',
    description: 'Change the agreement ONE partner will sign, before they sign it. action "replace": new title and paragraphs for section `section` (its number from get_partner_contract). "add": a new section placed after section `section` (0 = first). "remove": delete section `section`. "reset": back to the standard agreement. Always give both languages (en and fr) for replace and add: the two texts must say the same thing. A paragraph is a string; a bullet list is an array of strings. Refused once the partner has signed (that needs a written amendment). Show the user the exact new wording in both languages and get their yes before calling. The partner sees the new text the next time they open the agreement.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['action'], properties: {
      companyId: { type: 'string' }, providerId: { type: 'string' }, action: { type: 'string', enum: ['replace', 'add', 'remove', 'reset'] }, section: { type: 'integer', minimum: 0 },
      en: { type: 'object', additionalProperties: false, properties: { title: { type: 'string' }, paragraphs: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] } } } },
      fr: { type: 'object', additionalProperties: false, properties: { title: { type: 'string' }, paragraphs: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] } } } } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    run: async (a, key) => {
      try {
        const uid = await contractPartner(a)
        const by = `ai-connector:${key.name}`
        if (a.action === 'reset') {
          await resetContract(uid, by)
          await logAudit(key, 'edit_partner_contract', { action: 'reset', providerId: uid }, { ok: true, summary: 'Contract back to the standard agreement', targetId: uid })
          return { saved: true, providerId: uid, text: 'the standard agreement' }
        }
        const st = await contractState(uid)
        const pair = JSON.parse(JSON.stringify(st.custom?.content ?? standardContract())) as ContractPair
        const n = typeof a.section === 'number' ? a.section : -1
        const count = pair.en.sections.length
        if (pair.fr.sections.length !== count) throw new ToolError('the English and French texts of this contract no longer have the same sections; edit it in the admin (Sign-off > Edit this partner\'s contract)')
        const side = (v: unknown, lang: string) => {
          const x = (v ?? {}) as { title?: unknown; paragraphs?: unknown }
          const paragraphs = Array.isArray(x.paragraphs) ? x.paragraphs : []
          if (!str(x.title, 200) || paragraphs.length === 0) throw new ToolError(`give ${lang}: { title, paragraphs }`)
          return { heading: str(x.title, 200), blocks: paragraphs.map((b) => (Array.isArray(b) ? { kind: 'ul' as const, items: b.map((i) => String(i)) } : { kind: 'p' as const, text: String(b) })) }
        }
        if (a.action === 'remove') {
          if (n < 1 || n > count) throw new ToolError(`section must be 1 to ${count}`)
          pair.en.sections.splice(n - 1, 1); pair.fr.sections.splice(n - 1, 1)
        } else if (a.action === 'replace') {
          if (n < 1 || n > count) throw new ToolError(`section must be 1 to ${count}`)
          pair.en.sections[n - 1] = { ...side(a.en, 'en'), origin: pair.en.sections[n - 1].origin }
          pair.fr.sections[n - 1] = { ...side(a.fr, 'fr'), origin: pair.fr.sections[n - 1].origin }
        } else if (a.action === 'add') {
          if (n < 0 || n > count) throw new ToolError(`section must be 0 to ${count} (the new section goes after it)`)
          pair.en.sections.splice(n, 0, { ...side(a.en, 'en'), origin: null }); pair.fr.sections.splice(n, 0, { ...side(a.fr, 'fr'), origin: null })
        } else throw new ToolError('action must be replace, add, remove or reset')
        const r = await saveContract(uid, pair, by)
        await logAudit(key, 'edit_partner_contract', { action: a.action, section: n, providerId: uid }, { ok: true, summary: `Contract of ${st.partnerName || uid}: ${a.action} section ${n}`, targetId: uid })
        return { saved: true, providerId: uid, text: r.custom ? 'their own copy (not signed yet)' : 'the standard agreement', sections: (r.custom?.content ?? standardContract()).en.sections.length }
      } catch (e) { if (e instanceof ContractError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'list_pushes', title: 'Push messages', scope: 'read',
    description: 'Push messages asked for from the dashboard, newest first, with their audience, status (queued, scheduled, sent, failed, cancelled), send time and how many members were reached. Without companyId: Palmera\'s own messages. With companyId: that business\'s.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { companyId: { type: 'string' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => listPushes(a.companyId ? idArg(a.companyId, 'companyId') : null),
  },
  {
    name: 'send_push', title: 'Send or schedule a push message', scope: 'publish',
    description: `Send a push notification to members' phones, now or at a set time. This reaches real people and cannot be taken back once sent: show the user the exact title, message, audience and time, and get their yes first. Write it in BOTH languages (titleEn, bodyEn, titleFr, bodyFr): each member gets the one their app is set to. title and body alone go to everyone as written. Titles up to ${PUSH_TITLE_MAX} characters, bodies up to ${PUSH_BODY_MAX}. audience: "all" (every member), "city:<market id>", "event" (everyone with a booking on the listing in listingId), "interest" with interest: { categories, sources, city } (check it with push_audience_size first and tell the user how many members that is), or with companyId "guests" / "followers" of that business. sendAt: an ISO time (with time zone) to schedule it, between a minute and 60 days ahead; left out = as soon as possible. listingId also makes the push open that listing. A scheduled message can be cancelled with cancel_push until it goes out.`,
    inputSchema: { type: 'object', additionalProperties: false, required: ['audience'], properties: { audience: { type: 'string' }, titleEn: { type: 'string' }, bodyEn: { type: 'string' }, titleFr: { type: 'string' }, bodyFr: { type: 'string' }, title: { type: 'string', description: 'Only when it is the same text for everyone.' }, body: { type: 'string' }, companyId: { type: 'string' }, listingId: { type: 'string' }, sendAt: { type: 'string' }, interest: INTEREST_SCHEMA } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    run: async (a, key) => {
      try {
        const push = await requestPush({ interest: a.interest, by: `ai-connector:${key.name}`, companyId: a.companyId ? idArg(a.companyId, 'companyId') : null, audience: a.audience, title: a.title, body: a.body, titleEn: a.titleEn, titleFr: a.titleFr, bodyEn: a.bodyEn, bodyFr: a.bodyFr, experienceId: a.listingId, sendAt: a.sendAt, admin: true })
        await logAudit(key, 'send_push', { audience: a.audience, companyId: a.companyId, listingId: a.listingId, sendAt: a.sendAt, interest: a.interest }, { ok: true, summary: `Push "${push.title}" to ${push.audienceText || push.audience}${push.sendAt ? ` at ${push.sendAt}` : ''}`, targetId: push.id })
        return push
      } catch (e) { if (e instanceof PushError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'cancel_push', title: 'Cancel a push that has not gone out', scope: 'publish',
    description: 'Cancel a queued or scheduled push message before it is sent. Give pushId (from list_pushes), and companyId when it is a business\'s message.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['pushId'], properties: { pushId: { type: 'string' }, companyId: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      try {
        const push = await cancelPush({ pushId: str(a.pushId, 40), by: `ai-connector:${key.name}`, companyId: a.companyId ? idArg(a.companyId, 'companyId') : null })
        await logAudit(key, 'cancel_push', a, { ok: true, summary: `Push "${push.title}" cancelled`, targetId: push.id })
        return push
      } catch (e) { if (e instanceof PushError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'get_rewards_partners', title: 'Rewards partners', scope: 'read',
    description: 'The businesses where members can redeem their Palmera rewards, in the order the app shows them (position 1 first), with each one\'s dates and what can be redeemed there.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true },
    run: async () => (await getRewardsPartners()).map((p, i) => ({ position: i + 1, ...p })),
  },
  {
    name: 'set_rewards_partner', title: 'Add, change, move or remove a rewards partner', scope: 'publish',
    description: 'Make a business a rewards partner (a place where members redeem rewards), change it, or take it off. remove true: take the business off the list. Otherwise the business is added, or updated if it is already there: from / until are optional days (YYYY-MM-DD, null = no limit); rewards, when given, REPLACES what can be redeemed there: [{ title, limitPerMember (null = no limit), rewardId (the app\'s reward id, if known) }]; position is 1-based (1 = shown first; left out = keep its place, or the end for a new one). Fields left out keep their value. Members see it once the app reads this list.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId'], properties: {
      companyId: { type: 'string' }, remove: { type: 'boolean' }, position: { type: 'integer', minimum: 1 },
      from: { type: ['string', 'null'] }, until: { type: ['string', 'null'] },
      rewards: { type: 'array', maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['title'], properties: { title: { type: 'string' }, limitPerMember: { type: ['integer', 'null'] }, rewardId: { type: ['string', 'null'] } } } } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      try {
        const companyId = idArg(a.companyId, 'companyId')
        const cur = await getRewardsPartners()
        const at = cur.findIndex((p) => p.companyId === companyId)
        const rest = cur.filter((p) => p.companyId !== companyId)
        if (a.remove === true) {
          if (at < 0) throw new ToolError('that business is not a rewards partner')
        } else {
          const old = at >= 0 ? cur[at] : null
          const mine = { companyId, name: old?.name ?? '', from: a.from === undefined ? old?.from ?? null : (a.from as string | null), until: a.until === undefined ? old?.until ?? null : (a.until as string | null), rewards: Array.isArray(a.rewards) ? a.rewards : old?.rewards ?? [] }
          const pos = typeof a.position === 'number' && a.position >= 1 ? Math.min(a.position - 1, rest.length) : at >= 0 ? Math.min(at, rest.length) : rest.length
          rest.splice(pos, 0, mine as typeof cur[number])
        }
        const saved = await saveRewardsPartners(rest, `ai-connector:${key.name}`)
        await logAudit(key, 'set_rewards_partner', a, { ok: true, summary: a.remove === true ? 'Removed a rewards partner' : `Rewards partner saved: ${saved.find((p) => p.companyId === companyId)?.name ?? companyId}`, targetId: companyId })
        return { saved: true, partners: saved.map((p, i) => ({ position: i + 1, companyId: p.companyId, name: p.name })) }
      } catch (e) { if (e instanceof RewardsError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'get_handpicked', title: 'Handpicked for You', scope: 'read',
    description: 'The listings placed in "Handpicked for You" for each area, in the order members see them (position 1 first), with their category and dates. Several listings of one category are allowed. A paid placement.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true },
    run: async () => {
      const picks = await getHandpickedPicks()
      const rows = Object.entries(picks).flatMap(([city, list]) => list.map((s, i) => ({ city, position: i + 1, category: s.category, listingId: s.experienceId, from: s.from ?? null, until: s.until ?? null })))
      const ids = [...new Set(rows.map((r) => r.listingId).filter(Boolean))] as string[]
      const docs = ids.length ? await adminDb().getAll(...ids.map((i) => adminDb().collection('experiences').doc(i))) : []
      const title = new Map(docs.map((d) => [d.id, d.exists ? `${d.data()?.title} (${d.data()?.status})` : 'deleted listing']))
      return rows.map((r) => ({ ...r, listing: r.listingId ? title.get(r.listingId) : null }))
    },
  },
  {
    name: 'set_handpicked', title: 'Add or move a Handpicked listing', scope: 'publish',
    description: 'Add a listing to "Handpicked for You" for one area, or move it / change its dates if it is already there. It does NOT replace other picks: an area can hold several listings of the same category. position is 1-based (1 = shown first); leave it out to keep the listing where it is, or to add a new one at the end. To set the whole order at once use set_handpicked_order. To take one listing out use remove_handpicked. listingId null with a category removes every pick of that category in the area. The listing must be published and in that city unless the area is "all" (all of Senegal). Each change is logged, which is the record to bill a placement from.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['city', 'listingId'], properties: {
      city: { type: 'string', description: 'Enabled market id, lowercase, or "all".' }, category: { type: 'string', enum: [...MAIN_CATEGORY_IDS], description: 'Only needed with listingId null.' }, listingId: { type: ['string', 'null'] },
      position: { type: 'integer', minimum: 1, description: 'Where to show it, 1 = first.' },
      from: { type: ['string', 'null'], description: 'First day, YYYY-MM-DD. null = no start limit.' }, until: { type: ['string', 'null'], description: 'Last day, YYYY-MM-DD. null = no end limit.' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      try {
        const day = (v: unknown) => v === undefined ? undefined : v === null ? null : str(v, 10)
        const r = await setHandpicked({ city: str(a.city, 60), category: a.category ? str(a.category, 40) : undefined, experienceId: a.listingId === null ? null : idArg(a.listingId, 'listingId'), from: day(a.from), until: day(a.until), position: typeof a.position === 'number' ? a.position : null, by: `ai-connector:${key.name}` })
        await logAudit(key, 'set_handpicked', a, { ok: true, summary: r.slot ? `Handpicked in ${r.city}, position ${'position' in r ? r.position : '?'}: "${'title' in r ? r.title : ''}"` : `Cleared Handpicked ${r.category} in ${r.city}` })
        return { saved: true, ...r }
      } catch (e) { if (e instanceof CurationError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'set_handpicked_order', title: 'Set the Handpicked order', scope: 'publish',
    description: 'Replace one area\'s "Handpicked for You" with exactly these listings, in this order (first = shown first). A listing left out is removed from the area; one already there keeps its dates. Call get_handpicked first and show the user the new order before saving.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['city', 'listingIds'], properties: {
      city: { type: 'string', description: 'Enabled market id, lowercase, or "all".' }, listingIds: { type: 'array', maxItems: 40, items: { type: 'string' } } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      try {
        const city = str(a.city, 60).toLowerCase()
        const cur = new Map(((await getHandpickedPicks())[city] ?? []).map((p) => [p.experienceId, p]))
        const ids = (Array.isArray(a.listingIds) ? a.listingIds : []).map((x) => idArg(x, 'listingIds'))
        const r = await saveHandpickedPicks({ city, by: `ai-connector:${key.name}`, picks: ids.map((id) => ({ experienceId: id, from: cur.get(id)?.from ?? null, until: cur.get(id)?.until ?? null })) })
        await logAudit(key, 'set_handpicked_order', a, { ok: true, summary: `Handpicked order in ${city}: ${r.picks.map((p) => p.title).join(' > ') || 'empty'}` })
        return { saved: true, city, order: r.picks.map((p, i) => ({ position: i + 1, listingId: p.experienceId, title: p.title, category: p.category })) }
      } catch (e) { if (e instanceof CurationError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'remove_handpicked', title: 'Remove a Handpicked listing', scope: 'publish',
    description: 'Take one listing out of "Handpicked for You" in one area. The other picks keep their order.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['city', 'listingId'], properties: {
      city: { type: 'string', description: 'Enabled market id, lowercase, or "all".' }, listingId: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      try {
        const r = await removeHandpicked({ city: str(a.city, 60), experienceId: idArg(a.listingId, 'listingId'), by: `ai-connector:${key.name}` })
        await logAudit(key, 'remove_handpicked', a, { ok: true, summary: `Removed a Handpicked listing in ${r.city}` })
        return { saved: true, city: r.city, remaining: r.picks.length }
      } catch (e) { if (e instanceof CurationError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'get_listing_order', title: 'Order of a list', scope: 'read',
    description: 'The order members see for one list: "trending" (give area), "category" (give area and category) or "company" (a business\'s own page; give companyId). Returns the listings in the order shown, with whether Palmera pinned that order or it is the default (dated events soonest first, then everyday listings; past events dropped).',
    inputSchema: { type: 'object', additionalProperties: false, required: ['list'], properties: {
      list: { type: 'string', enum: ['trending', 'category', 'company'] }, area: { type: 'string', description: 'Enabled market id, lowercase, or "all" (all of Senegal).' },
      category: { type: 'string', enum: [...MAIN_CATEGORY_IDS] }, companyId: { type: 'string' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const { orderKey, validOrderKey, inList, effectiveOrder, eventStart } = await import('@/lib/listing-order')
      const k = orderKey({ list: a.list as 'trending' | 'category' | 'company', area: a.area ? str(a.area, 40) : 'all', category: a.category ? str(a.category, 40) : undefined, companyId: a.companyId ? idArg(a.companyId, 'companyId') : undefined })
      if (!validOrderKey(k)) throw new ToolError('give area for trending, area and category for category, companyId for company')
      const [lists, snap] = await Promise.all([getOrdering(), adminDb().collection('experiences').where('status', '==', 'published').get()])
      const all = snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id })) as { id: string; title?: string; provider?: string }[]
      const rows = effectiveOrder(inList(all, k), lists[k])
      return { list: k, pinned: !!lists[k]?.length, order: rows.map((e, i) => { const st = eventStart(e); return { position: i + 1, listingId: e.id, title: e.title ?? '', business: e.provider ?? '', date: st ? new Date(st).toISOString().slice(0, 10) : null } }) }
    },
  },
  {
    name: 'set_listing_order', title: 'Set the order of a list', scope: 'publish',
    description: 'Pin the order of one list members see: "trending" (area), "category" (area and category) or "company" (companyId). listingIds are shown first, in this order; live listings left out follow in the default order. An empty listingIds puts the list back to the default. Call get_listing_order first and show the user the new order before saving. Members see it once the apps read this.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['list', 'listingIds'], properties: {
      list: { type: 'string', enum: ['trending', 'category', 'company'] }, area: { type: 'string', description: 'Enabled market id, lowercase, or "all".' },
      category: { type: 'string', enum: [...MAIN_CATEGORY_IDS] }, companyId: { type: 'string' }, listingIds: { type: 'array', maxItems: 200, items: { type: 'string' } } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      try {
        const { orderKey } = await import('@/lib/listing-order')
        const k = orderKey({ list: a.list as 'trending' | 'category' | 'company', area: a.area ? str(a.area, 40) : 'all', category: a.category ? str(a.category, 40) : undefined, companyId: a.companyId ? idArg(a.companyId, 'companyId') : undefined })
        const r = await saveOrdering({ key: k, ids: (Array.isArray(a.listingIds) ? a.listingIds : []).map((x) => idArg(x, 'listingIds')), by: `ai-connector:${key.name}` })
        await logAudit(key, 'set_listing_order', a, { ok: true, summary: r.ids.length ? `Pinned the order of ${k} (${r.ids.length} listings)` : `${k} back to the default order` })
        return { saved: true, list: k, pinned: r.ids.length }
      } catch (e) { if (e instanceof CurationError) throw new ToolError(e.message); throw e }
    },
  },
  {
    name: 'list_bookings', title: 'List bookings', scope: 'read',
    description: 'Recent bookings, newest first, with status, date, party size, nights (stays), the options and extras the guest chose, and total (XOF). Guests are shown by first name only.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      status: { type: 'string', enum: ['pending', 'confirmed', 'completed', 'declined', 'cancelled', 'no_show'] }, companyId: { type: 'string' },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const st = str(a.status), co = str(a.companyId, 128)
      // One business: all of its bookings, not its share of the latest 400.
      const found = co ? await adminDb().collection('bookings').where('companyId', '==', co).get() : await adminDb().collection('bookings').orderBy('createdAt', 'desc').limit(400).get()
      const ms = (d: Doc) => d.createdAt?.toMillis?.() ?? 0
      const snap = { docs: co ? [...found.docs].sort((x, y) => ms(y.data()) - ms(x.data())) : found.docs }
      const lim = Math.min(100, Math.max(1, Number(a.limit) || 25))
      const rows = snap.docs.map((d) => ({ id: d.id, b: d.data() }))
        .filter(({ b }) => typeof b.providerId === 'string' && typeof b.bookingTotal === 'number' && (!st || b.status === st) && (!co || b.companyId === co))
        .slice(0, lim)
        .map(({ id, b }) => ({ id, title: b.title || '', company: b.provider || '', status: b.status, when: iso(b.scheduledFor), guests: b.guestCount ?? null,
          nights: b.nights ?? b.checkout?.nights ?? null,
          chosen: (Array.isArray(b.selections) ? b.selections : []).map((s: Doc) => ({ name: String(s?.name || ''), quantity: Number(s?.quantity) || 1, priceXof: Number(s?.price) || 0 })),
          basePriceXof: b.basePrice ?? null, priceRequest: b.priceRequest === true, ageConfirmed: b.ageConfirmed ?? null,
          totalXof: b.bookingTotal, type: b.mode, paid: b.payment?.status === 'completed', guest: String(b.customerName || '').trim().split(/\s+/)[0] || null, createdAt: iso(b.createdAt) }))
      return { count: rows.length, bookings: rows }
    },
  },
  ...ADMIN_TOOLS,
]

export const toolsFor = (key: AiKeyCtx) => TOOLS.filter((t) => key.scopes.includes(t.scope) && (key.companyId ? BUSINESS_TOOLS.has(t.name) : !t.businessOnly))
