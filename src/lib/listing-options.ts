// What a listing save has to do to the `options` subcollection, worked out
// from what is stored and what the editor holds. Pure, so it can be tested
// without a database; `saveExperienceWithOptions` turns the plan into ONE
// write batch.
import type { Option, OptionGroup } from './schema'

type EditorOption = Option & { _isNew?: boolean }
export type EditorGroups = (OptionGroup & { options: EditorOption[] })[]

export interface OptionPlan {
  /** Options to write. `id` is the existing document to overwrite, or null for a new one. */
  sets: { id: string | null; data: Omit<Option, 'id'> }[]
  /** Stored options the editor no longer has: delete these. */
  deletes: string[]
}

/** A table's people range, tidied: whole numbers, min no larger than max,
 *  and `peopleIncluded` kept as the maximum for builds that read one number. */
export function tableFields(o: { peopleIncluded?: number | null; peopleMin?: number | null; peopleMax?: number | null; minimumSpend?: boolean | null }, isTable: boolean) {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(100, Math.floor(v)) : null)
  if (!isTable) return { peopleIncluded: n(o.peopleIncluded), peopleMin: null, peopleMax: null, minimumSpend: false }
  const max = n(o.peopleMax) ?? n(o.peopleIncluded)
  const min = n(o.peopleMin)
  const ranged = max !== null && min !== null && min < max
  return { peopleIncluded: max ?? min, peopleMin: ranged ? min : null, peopleMax: ranged ? max : null, minimumSpend: o.minimumSpend === true }
}

const WRIST = ['white', 'blue', 'gold']
/** Dec 17 to Dec 19 fields, tidied so nothing undefined is stored. */
/** Which bookings unlock an add-on-only option; null when it is sold normally. */
export function cleanAddOn(v: Option['addOnOnly']): NonNullable<Option['addOnOnly']> | null {
  const ids = [...new Set((Array.isArray(v?.listingIds) ? v!.listingIds : []).map(String).filter((x) => /^[A-Za-z0-9_-]{4,40}$/.test(x)))].slice(0, 60)
  if (!v || !ids.length) return null
  const day = (d: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '')) ? String(d) : null)
  const from = day(v.from), to = day(v.to)
  return { listingIds: ids, from: from && to && to < from ? to : from, to: from && to && to < from ? from : to }
}

export function doorFields(o: Partial<Option>, kind: string | null | undefined) {
  const counted = kind === 'tables' || kind === 'tickets'
  const w = String(o.wristband || '').trim().slice(0, 24)
  const batch = counted && typeof o.releaseBatch === 'number' && o.releaseBatch > 0 ? Math.min(1000, Math.floor(o.releaseBatch)) : null
  const mode = kind === 'tables' && (o.bottleMode === 'guest_picks' || o.bottleMode === 'set') ? o.bottleMode : null
  const bottles = mode ? [...new Set((o.bottles || []).map((b) => String(b).trim().slice(0, 60)).filter(Boolean))].slice(0, 30) : []
  const tables = kind === 'tables'
  const numbers = tables ? [...new Set((o.tableNumbers || []).map((n) => String(n).trim().slice(0, 8)).filter(Boolean))].slice(0, 80) : []
  const spots = (tables ? o.tableSpots || [] : []).filter((s) => numbers.includes(s?.number) && [s.x, s.y].every((v) => typeof v === 'number' && v >= 0 && v <= 1))
  return {
    addOnOnly: cleanAddOn(o.addOnOnly),
    color: tables && /^#[0-9a-f]{6}$/i.test(String(o.color || '')) ? String(o.color).toUpperCase() : null,
    tableNumbers: numbers.length ? numbers : null,
    tableSpots: spots.length ? spots.map(({ number, x, y }) => ({ number, x, y })) : null,
    soldOutAt: o.soldOutAt ?? null,
    withPayingAdult: kind === 'tickets' || kind === 'extra_guests' ? o.withPayingAdult === true : null,
    wristband: w ? (WRIST.includes(w.toLowerCase()) ? w.toLowerCase() : w) : null,
    // Null = never set: the apps then use their own default (a table
    // includes entry; an "extra guest" name needs a table). An explicit
    // false would switch that default off, so it is only written on purpose.
    entryIncluded: typeof o.entryIncluded === 'boolean' ? o.entryIncluded : null,
    requiresTable: kind === 'extra_guests' && typeof o.requiresTable === 'boolean' ? o.requiresTable : null,
    guestsMustBeMembers: o.guestsMustBeMembers === true,
    releaseBatch: batch,
    salesPaused: o.salesPaused === true,
    soldOnWebsite: o.soldOnWebsite !== false,
    bottleMode: mode && bottles.length ? mode : null,
    bottles: mode && bottles.length ? bottles : null,
    bottlesIncluded: mode && bottles.length ? Math.min(20, Math.max(1, Math.floor(Number(o.bottlesIncluded) || (mode === 'set' ? bottles.length : 3)))) : null,
  }
}

/** Stock for tickets and tables: whole numbers, nothing sold outside without a stock. */
export function stockFields(o: { stockPerNight?: number | null; soldOutside?: number | null }, counted: boolean) {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(100_000, Math.floor(v)) : null)
  const stock = counted ? n(o.stockPerNight) : null
  const out = stock === null ? null : n(o.soldOutside)
  return { stockPerNight: stock, soldOutside: out && out > 0 ? Math.min(out, stock ?? out) : null }
}

export function planOptionWrites(existing: Option[], groups: EditorGroups): OptionPlan {
  const existingIds = new Set(existing.map((o) => o.id).filter((x): x is string => !!x))
  const kept = new Set<string>()
  const sets: OptionPlan['sets'] = []
  for (const g of groups) {
    // Cheapest first inside each set, the order guests see in the apps
    // (Eric, Dec 4, item 16). Equal prices keep the order the editor had.
    cheapestFirst(g.options.map((o) => ({ ...o, price: fromPrice(o, g) }))).forEach((o, index) => {
      const { id, _isNew, ...raw } = o
      void _isNew
      // Eric (Dec 4): never write undefined to Firestore.
      const byGuests = guestPricesAllowed(g) ? cleanGuestPrices(raw.occupancyPrices) : []
      const data = { ...raw, sortOrder: index, perNight: !!raw.perNight, availableUntil: raw.availableUntil ?? null,
                     ...tableFields(raw, g.kind === 'tables'),
                     // Sold out is always off sale too (see Option.soldOut).
                     ...stockFields(raw, g.kind === 'tables' || g.kind === 'tickets'),
                     soldOut: raw.soldOut === true, // Add-on only with no listing chosen yet: still not on sale to everyone.
                     active: raw.soldOut === true || raw.addOnOnly ? false : raw.active !== false,
                     // With prices by guests, `price` is the price for the
                     // smallest party listed: the "from" price, and what an
                     // app build that does not read the table charges.
                     price: byGuests.length ? byGuests[0].price : raw.price,
                     occupancyPrices: byGuests.length ? byGuests : null,
                     ...doorFields(raw, g.kind),
                     // A child's price per meal plan (extra guests sets only).
                     pricesByPlan: g.kind === 'extra_guests' && Array.isArray(raw.pricesByPlan) && raw.pricesByPlan.length
                       ? raw.pricesByPlan.filter((r) => r && r.plan && r.price >= 0).map((r) => ({ optionId: r.optionId ?? null, plan: String(r.plan).slice(0, 120), price: Math.round(r.price) })) : null }
      // An id the store does not have (a duplicated listing's copies, or an
      // id used twice) becomes a new document rather than being trusted.
      const keep = !!id && existingIds.has(id) && !kept.has(id)
      if (keep) kept.add(id!)
      sets.push({ id: keep ? id! : null, data })
    })
  }
  return { sets, deletes: [...existingIds].filter((id) => !kept.has(id)) }
}

/** An option's price table by number of guests, ready to store: whole
 *  numbers, one row per party size (the last one entered wins), smallest
 *  party first. Rows without a party size are dropped; a price of 0 is kept
 *  (included at no extra cost for that party size). */
export function cleanGuestPrices(rows: unknown): { guests: number; price: number }[] {
  if (!Array.isArray(rows)) return []
  const byGuests = new Map<number, number>()
  for (const r of rows) {
    const guests = Math.round(Number((r as { guests?: unknown })?.guests))
    const price = Math.round(Number((r as { price?: unknown })?.price))
    if (!Number.isFinite(guests) || guests < 1 || guests > 50 || !Number.isFinite(price) || price < 0) continue
    byGuests.set(guests, price)
  }
  return [...byGuests.entries()].sort((a, b) => a[0] - b[0]).map(([guests, price]) => ({ guests, price }))
}

/** Sets where the guests ARE the thing bought (tickets, tables, extra
 *  guests) cannot also price by party size. */
export function guestPricesAllowed(group: { kind?: string | null }): boolean {
  return !['tickets', 'tables', 'extra_guests'].includes(group.kind || '')
}

/** True when an option costs something for at least one party size. */
export function optionHasPrice(o: { price?: number | null; occupancyPrices?: unknown }): boolean {
  return (o.price || 0) > 0 || cleanGuestPrices(o.occupancyPrices).some((r) => r.price > 0)
}

/** The price an option is listed and sorted at. */
function fromPrice(o: { price?: number | null; occupancyPrices?: unknown }, group: { kind?: string | null }): number {
  const rows = guestPricesAllowed(group) ? cleanGuestPrices(o.occupancyPrices) : []
  return rows.length ? rows[0].price : (o.price || 0)
}

/** The price a party of `guests` pays for an option: the row for exactly
 *  that many, else the next larger party, else the largest listed. The same
 *  rule the apps use for a listing's `occupancyPrices`. */
export function optionPriceFor(o: { price?: number | null; occupancyPrices?: unknown }, guests: number): number {
  const rows = cleanGuestPrices(o.occupancyPrices)
  if (!rows.length) return o.price || 0
  return (rows.find((r) => r.guests === guests) ?? rows.find((r) => r.guests > guests) ?? rows[rows.length - 1]).price
}

/** Options in the order guests see them: price ascending, ties in their
 *  current order. Used by the editor's save and by the AI connector. */
export function cheapestFirst<T extends { price?: number | null }>(options: T[]): T[] {
  return options.map((o, i) => ({ o, i })).sort((a, b) => (a.o.price || 0) - (b.o.price || 0) || a.i - b.i).map((x) => x.o)
}

/** Options replaced from outside the editor (the AI connector) keep what the
 *  sender does not know about: the document (checkout links and printed QR
 *  codes carry its id) and every setting not sent, matched by name. */
const KEPT = ['wristband', 'entryIncluded', 'requiresTable', 'guestsMustBeMembers', 'releaseBatch', 'salesPaused', 'soldOnWebsite', 'bottleMode', 'bottles', 'bottlesIncluded', 'addOnOnly', 'color', 'tableNumbers', 'tableSpots', 'soldOutAt', 'withPayingAdult', 'pricesByPlan', 'nameFr', 'descriptionFr', 'i18nAuto'] as const
const nameKey = (v: unknown) => String(v ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
export function keepOptionSettings(existing: Option[], next: Option[]): { id: string | null; data: Record<string, unknown> }[] {
  const left = [...existing]
  return next.map((o) => {
    const i = left.findIndex((x) => x.id && nameKey(x.name) === nameKey(o.name))
    if (i < 0) return { id: null, data: { ...o } }
    const [old] = left.splice(i, 1)
    const data: Record<string, unknown> = { ...o }
    for (const k of KEPT) if (data[k] == null && (old as unknown as Record<string, unknown>)[k] != null) data[k] = (old as unknown as Record<string, unknown>)[k]
    if (!data.img && old.img) data.img = old.img
    if (!(data.gallery as unknown[] | undefined)?.length && old.gallery?.length) data.gallery = old.gallery
    // Sold only as an add-on: never back on general sale by accident.
    if (data.addOnOnly) data.active = false
    return { id: old.id!, data }
  })
}
