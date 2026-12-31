// The team activity log (Jordan, Dec 24 to 28 list: 91): what is compared,
// and how. Pure: the browser takes the "before" with these functions, the
// server takes the "after" from the database with the same ones.
// Entries live in companies/{id}/activity, written and read only by
// /api/partner/activity (the rules give no client access).
type Doc = Record<string, unknown>
export type Value = string | number | boolean | null
export type Snapshot = Record<string, Value>
export interface Change { field: string; item?: string; from: Value; to: Value }
export const ACTIVITY_KINDS = ['listing', 'booking', 'team', 'business', 'payout'] as const
export type ActivityKind = typeof ACTIVITY_KINDS[number]
export interface ActivityEntry {
  id: string; at: string | null; who: string; role: string; kind: ActivityKind
  action: 'created' | 'changed' | 'deleted'; title: string; changes: Change[]; note?: string
}

const LISTING = ['title', 'description', 'price', 'priceUnit', 'mode', 'status', 'confirmationType', 'comingSoon', 'priceOnRequest', 'minAge', 'eventDate', 'eventEnd',
  'schedule', 'closedDays', 'availability', 'minGuests', 'maxGuests', 'totalSpots', 'location', 'city', 'mapsLink', 'category', 'subcategory', 'img', 'gallery', 'webPhoto', 'webPhotoPhone',
  'webCheckout', 'shownOn', 'cancellationPolicy', 'cancelDeadlineHours', 'seasonalPrices', 'occupancyPrices', 'dayUse', 'includes', 'excludes', 'highlights', 'menus', 'menuUrl', 'womenOnly', 'private', 'orderAtEvent', 'dressCode'] as const
const OPTION = ['name', 'description', 'price', 'active', 'soldOut', 'salesPaused', 'soldOnWebsite', 'stockPerNight', 'soldOutside', 'maxQuantityPerBooking', 'availableUntil', 'occupancyPrices', 'pricesByPlan', 'peopleIncluded', 'img'] as const
const BUSINESS = ['name', 'legalName', 'description', 'phone', 'whatsapp', 'email', 'instagram', 'tiktok', 'websiteOrSocial', 'address', 'city', 'mapsLink', 'category', 'logo', 'heroPhoto', 'gallery', 'locations', 'operations', 'womenOnly', 'managerPages'] as const
const BOOKING = ['status', 'scheduledFor', 'proposedTime', 'refundState'] as const
const TEAM = ['role', 'status'] as const
/** Shown as "changed", never quoted: long, or meaningless to read. */
const OPAQUE = new Set(['description', 'schedule', 'closedDays', 'availability', 'mapsLink', 'img', 'gallery', 'webPhoto', 'webPhotoPhone', 'cancellationPolicy', 'seasonalPrices', 'occupancyPrices', 'pricesByPlan', 'dayUse',
  'includes', 'excludes', 'highlights', 'menus', 'menuUrl', 'logo', 'heroPhoto', 'locations', 'operations', 'managerPages', 'proposedTime'])
const SEP = '\u0001'

/** The same text for the same value in the browser and on the server. */
function plain(v: unknown): unknown {
  if (v == null || v === '') return null
  if (v instanceof Date) return v.toISOString()
  if (typeof v !== 'object') return v
  const o = v as Doc & { toDate?: () => Date }
  if (typeof o.toDate === 'function') return o.toDate().toISOString()
  if (Array.isArray(v)) return v.length ? v.map(plain) : null
  const keys = Object.keys(o).sort().filter((k) => plain(o[k]) != null)
  return keys.length ? Object.fromEntries(keys.map((k) => [k, plain(o[k])])) : null
}
/** A short mark for a long value: enough to see that it changed. */
function mark(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return `#${s.length}.${h.toString(36)}`
}
function take(d: Doc, fields: readonly string[], prefix = ''): Snapshot {
  const out: Snapshot = {}
  for (const f of fields) {
    const v = plain(d[f])
    // An absent switch and a switch that is off read the same (sold on the website is on unless off).
    const same = v == null || (f === 'soldOnWebsite' ? v === true : v === false && f !== 'active')
    if (same) continue
    out[prefix + f] = OPAQUE.has(f) || typeof v === 'object' ? mark(JSON.stringify(v)) : typeof v === 'string' ? v.slice(0, 200) : (v as Value)
  }
  return out
}
export const snapListing = (e: Doc, options: Doc[]): Snapshot =>
  Object.assign(take(e, LISTING), ...options.map((o) => take({ ...o, name: o.name || '—' }, OPTION, `${String(o.id)}${SEP}`)))
export const snapBusiness = (c: Doc) => take(c, BUSINESS)
export const snapTeam = (m: Doc) => take(m, TEAM)
export const snapBooking = (b: Doc) => take({ ...b, refundState: (b.payment as Doc | undefined)?.refundState }, BOOKING)
export const tracksListing = (patch: Doc) => Object.keys(patch).some((k) => (LISTING as readonly string[]).includes(k))
export const tracksBusiness = (patch: Doc) => Object.keys(patch).some((k) => (BUSINESS as readonly string[]).includes(k))

/** What changed between two snapshots, tickets named rather than numbered. */
export function diff(before: Snapshot, after: Snapshot): Change[] {
  const out: Change[] = []
  const itemOf = (k: string) => (k.includes(SEP) ? k.split(SEP)[0] : null)
  const nameOf = (id: string) => String(before[`${id}${SEP}name`] ?? after[`${id}${SEP}name`] ?? '—')
  const has = (s: Snapshot, id: string) => `${id}${SEP}name` in s
  const whole = new Set<string>()
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)].map(itemOf))) {
    if (!id || has(before, id) === has(after, id)) continue
    whole.add(id)
    const s = has(after, id) ? after : before
    const price = s[`${id}${SEP}price`] ?? 0
    out.push(has(after, id) ? { field: 'added', item: nameOf(id), from: null, to: price } : { field: 'removed', item: nameOf(id), from: price, to: null })
  }
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const id = itemOf(k)
    if (id && whole.has(id)) continue
    const from = before[k] ?? null, to = after[k] ?? null
    if (from === to) continue
    const field = id ? k.split(SEP)[1] : k
    out.push({ field, ...(id ? { item: nameOf(id) } : {}), from: OPAQUE.has(field) ? null : from, to: OPAQUE.has(field) ? null : to })
  }
  return out.slice(0, 60)
}
/** A "before" sent by a browser: only the shape a snapshot can have. */
export function cleanSnapshot(v: unknown): Snapshot | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const out: Snapshot = {}
  for (const [k, x] of Object.entries(v as Doc).slice(0, 2000)) {
    if (k.length > 90) continue
    if (typeof x === 'string') out[k] = x.slice(0, 200)
    else if (typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))) out[k] = x
  }
  return out
}
