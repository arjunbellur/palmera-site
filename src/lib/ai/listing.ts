// Turns a connector request into the SAME listing document the partner
// editor saves (ExperienceModal.handleSave → saveExperienceWithOptions →
// addExperience). Pure: no I/O, so it is testable and a dry run costs
// nothing. Anything the editor derives is derived here the same way —
// legacy `category`, `availability`/`closedDays`, `cancelDeadlineHours`,
// `guests`, `currency`, `needsReview`. Photos are never set here: a listing
// made through the connector stays a draft until a person adds them.
import type { CancellationTier, Experience, Option, OptionGroup, OptionGroupKind } from '@/lib/schema'
import { cheapestFirst, cleanGuestPrices, guestPricesAllowed, optionHasPrice, stockFields, tableFields } from '@/lib/listing-options'
import { mapsLinkFor, parseMapsLink } from '@/lib/maps-link'
import { whatsappNumber } from '@/lib/contact'
import { DEFAULT_TIER_HOURS } from '@/lib/schema'
import { availabilityFromSchedule } from '@/lib/availability'
import { classifyListing, isMainCategoryId, isSubcategoryId, legacyCategoryFor, mainOfSub, type MainCategoryId } from '@/lib/categories'

export const LISTING_LANGUAGES = ['French', 'English', 'Wolof', 'Arabic', 'Spanish'] as const
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
export const TIERS: CancellationTier[] = ['flexible', 'moderate', 'strict', 'firm', 'week', 'two_weeks', 'month', 'non_refundable']

export const SET_TYPES: OptionGroupKind[] = ['tickets', 'tables', 'bottles', 'extra_guests']

export interface OptionGroupInput {
  name: string
  /** choice = the guest must pick exactly one · extras = optional add-ons, several allowed */
  kind: 'choice' | 'extras'
  /** What an extras set is, so the apps give it its own section (stored as `optionGroups[].kind`). */
  type?: OptionGroupKind | null
  options: {
    name: string; price?: number; description?: string; maxQuantity?: number
    /** Charged once per night of a stay. */
    perNight?: boolean
    /** The option leaves the app at this moment: "YYYY-MM-DDTHH:MM", Dakar time. */
    availableUntil?: string | null
    /** People a table includes. */
    peopleIncluded?: number | null
    /** A table's party range; peopleMax replaces peopleIncluded. */
    peopleMin?: number | null
    peopleMax?: number | null
    /** Tables: the price is a minimum spend. */
    minimumSpend?: boolean
    /** Tickets and tables: how many can be sold for one night. */
    stock?: number | null
    /** Of that stock, sold outside Palmera (dated events). */
    soldOutside?: number | null
    /** Still listed, greyed, not bookable. */
    soldOut?: boolean
    /** Switched off: not shown in the app, kept for later. */
    hidden?: boolean
    /** False = sold in the app only. */
    soldOnWebsite?: boolean
    /** The option's price by number of guests (a hotel rate card). Replaces `price`. */
    occupancyPrices?: { guests: number; price: number }[]
  }[]
}

export interface ListingInput {
  title?: string
  description?: string
  mainCategory?: string
  subcategory?: string | null
  city?: string
  location?: string
  mapsLink?: string | null
  /** Where the listing sits on the app's map. */
  pin?: { lat: number; lng: number } | null
  mode?: 'paid' | 'reservation'
  price?: number | null
  priceUnit?: 'flat' | 'per_person'
  confirmationType?: 'instant' | 'provider_confirmed'
  cancellationTier?: CancellationTier
  /** A sentence guests read under the cancellation terms. */
  cancellationNote?: string | null
  /** Listed with a "Coming soon" label; booking is off. */
  comingSoon?: boolean
  /** Minimum age, e.g. 18. */
  minAge?: number | null
  /** For women only: shown as a label in the app and on the website. */
  womenOnly?: boolean
  /** A private event: only invited people see it. */
  private?: boolean
  /** Phones invited to a private event, +country form. */
  invitedPhones?: string[]
  /** Guests may book it as a repeating booking. */
  recurring?: boolean
  /** false hides the "others joining" counter at checkout. */
  othersCanJoin?: boolean
  /** No public price: the guest sends a request and the partner answers. */
  priceOnRequest?: boolean
  /** Stays: nightly price by number of guests. */
  occupancyPrices?: { guests: number; price: number }[]
  /** Yearly seasons, "MM-DD" inclusive, each with its own price. */
  seasonalPrices?: { name?: string; start: string; end: string; price: number }[]
  minGuests?: number
  maxGuests?: number
  /** A dated one-time event (Dakar time). Mutually exclusive with `hours`. */
  event?: { date: string; start?: string; end?: string } | null
  /** Weekly bookable hours. `days` empty = every day; `byDay[Mon] = null` closes that day. */
  hours?: { open: string; close: string; days?: string[]; byDay?: Record<string, { open: string; close: string } | null> } | null
  /** Stays only. */
  checkInTime?: string | null
  checkOutTime?: string | null
  minNights?: number | null
  includes?: string[]
  highlights?: string[]
  excludes?: string[]
  languages?: string[]
  dressCode?: string | null
  optionGroups?: OptionGroupInput[]
}

export interface ListingRefs {
  company: { id: string; name: string; providerId: string; city?: string; whatsapp?: string }
  enabledCities: string[]
  tierHours: Partial<Record<CancellationTier, number>>
}

type GroupWithOptions = OptionGroup & { options: Option[] }
export type BuiltListing =
  | { ok: true; data: Partial<Experience>; groups: GroupWithOptions[] | null }
  | { ok: false; problems: string[] }

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const DATETIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max)
const list = (v: unknown, maxItems: number, maxLen: number) => (Array.isArray(v) ? v.map((x) => clean(x, maxLen)).filter(Boolean).slice(0, maxItems) : [])
/** A whole number, or NaN — 12.5 is rejected, never rounded (money and head counts). */
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : NaN)

/** Build the full document from a complete input. `existingGroups` keeps the
 *  current option groups (and their ids) when an update does not touch them;
 *  `existingHasPaidOption` then decides the currency the same way. */
export function buildListing(input: ListingInput, refs: ListingRefs, existing?: { optionGroups: OptionGroup[]; hasPaidOption: boolean; customNotes?: string | null }): BuiltListing {
  const problems: string[] = []
  const title = clean(input.title, 120)
  if (!title) problems.push('title is required')

  // ── Category: main is required; sub is validated against it, else classified from the title.
  let main: MainCategoryId | null = isMainCategoryId(input.mainCategory) ? input.mainCategory : null
  let sub: string | null = input.subcategory ? String(input.subcategory) : null
  if (sub && !isSubcategoryId(sub)) { problems.push(`subcategory "${sub}" is not a known id (call listing_options)`); sub = null }
  if (!main && sub) main = mainOfSub(sub)
  if (!main) problems.push('mainCategory is required: dining, experiences, entertainment, sports_wellness, stay or rentals')
  if (main && sub && mainOfSub(sub) !== main) { problems.push(`subcategory "${sub}" does not belong to ${main}`); sub = null }
  if (main && !sub) sub = classifyListing({ mainCategory: main, title, tag: null }).sub

  // ── City: defaults to the company's; must be an enabled market.
  const city = clean(input.city || refs.company.city, 60).toLowerCase()
  if (!city) problems.push('city is required (call listing_options for the enabled cities)')
  else if (!refs.enabledCities.includes(city)) problems.push(`city "${city}" is not an enabled market: ${refs.enabledCities.join(', ')}`)

  // ── Price
  const priceIn = input.price == null ? null : int(input.price)
  if (priceIn !== null && (Number.isNaN(priceIn) || priceIn < 0 || priceIn > 100_000_000)) problems.push('price must be a whole number of XOF')
  const priceOnRequest = input.priceOnRequest === true
  const mode = priceOnRequest ? 'reservation' : (input.mode ?? (priceIn && priceIn > 0 ? 'paid' : 'reservation'))
  if (mode !== 'paid' && mode !== 'reservation') problems.push('mode must be paid or reservation')
  if (priceOnRequest && input.mode === 'paid') problems.push('priceOnRequest listings have no price: leave mode out or use "reservation"')
  const isPaid = mode === 'paid'
  // A paid listing may have a base price of 0 when its options carry the
  // price (ticket tiers, tables): checked below, once the options are known.
  const basePrice = isPaid ? (priceIn && priceIn > 0 ? priceIn : 0) : null
  const priceUnit = input.priceUnit ?? 'flat'
  if (priceUnit !== 'flat' && priceUnit !== 'per_person') problems.push('priceUnit must be flat or per_person')
  const confirmationType = input.confirmationType ?? 'provider_confirmed'
  if (confirmationType !== 'instant' && confirmationType !== 'provider_confirmed') problems.push('confirmationType must be instant or provider_confirmed')
  const tier = input.cancellationTier ?? 'moderate'
  if (!TIERS.includes(tier)) problems.push(`cancellationTier must be one of ${TIERS.join(', ')}`)

  // ── Group size (0 max = no limit, as in the editor)
  const minGuests = Math.max(1, Number.isNaN(int(input.minGuests ?? 1)) ? 1 : int(input.minGuests ?? 1))
  const maxRaw = int(input.maxGuests ?? 10)
  const maxGuests = maxRaw === 0 ? 0 : Math.max(minGuests, Number.isNaN(maxRaw) ? minGuests : maxRaw)

  // ── When: a dated event, weekly hours, or (stays) check-in/out.
  const isStay = main === 'stay'
  const isOneTime = !!input.event
  if (input.event && input.hours) problems.push('give either event (one-time) or hours (ongoing), not both')
  let eventDate: Date | null = null, eventEnd: Date | null = null
  if (input.event) {
    const { date, start = '19:00', end = '23:00' } = input.event
    if (!DATE.test(String(date))) problems.push('event.date must be YYYY-MM-DD')
    if (!TIME.test(start) || !TIME.test(end)) problems.push('event.start and event.end must be HH:MM (24h)')
    if (DATE.test(String(date)) && TIME.test(start) && TIME.test(end)) {
      // Dakar is UTC all year, so the wall-clock time IS the UTC time.
      eventDate = new Date(`${date}T${start}:00Z`); eventEnd = new Date(`${date}T${end}:00Z`)
      if (Number.isNaN(eventDate.getTime())) { problems.push('event.date is not a real date'); eventDate = null; eventEnd = null }
      // An end at or before the start is the next day (a party from 23:00 to 05:00), as in the editor.
      else if (eventEnd.getTime() <= eventDate.getTime()) eventEnd = new Date(eventEnd.getTime() + 86400_000)
    }
  }
  let schedule: Experience['schedule'] = null
  if (!isOneTime) {
    const h = input.hours
    if (h) {
      if (!TIME.test(String(h.open)) || !TIME.test(String(h.close))) problems.push('hours.open and hours.close must be HH:MM (24h)')
      const days = (h.days ?? []).map((d) => clean(d, 3)).map((d) => d.charAt(0).toUpperCase() + d.slice(1).toLowerCase())
      const badDay = days.find((d) => !(DAYS as readonly string[]).includes(d))
      if (badDay) problems.push(`hours.days: "${badDay}" is not one of ${DAYS.join(', ')}`)
      const byDay: Record<string, { open: string; close: string } | null> = {}
      for (const [k, v] of Object.entries(h.byDay ?? {})) {
        const key = k.slice(0, 3).toLowerCase()
        if (!['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(key)) { problems.push(`hours.byDay: "${k}" is not a weekday`); continue }
        if (v === null) byDay[key] = null
        else if (TIME.test(String(v?.open)) && TIME.test(String(v?.close))) byDay[key] = { open: v.open, close: v.close }
        else problems.push(`hours.byDay.${k} must be {open, close} in HH:MM, or null for closed`)
      }
      schedule = { ...(days.length ? { days } : {}), hours: isStay ? null : { same: { open: h.open, close: h.close }, ...(Object.keys(byDay).length ? { byDay } : {}) } }
    } else {
      schedule = { hours: isStay ? null : { same: { open: '09:00', close: '18:00' } } }
    }
  }
  for (const [k, v] of [['checkInTime', input.checkInTime], ['checkOutTime', input.checkOutTime]] as const) {
    if (v != null && !TIME.test(String(v))) problems.push(`${k} must be HH:MM (24h)`)
  }
  const minNights = input.minNights == null ? null : int(input.minNights)
  if (minNights !== null && (Number.isNaN(minNights) || minNights < 1 || minNights > 365)) problems.push('minNights must be between 1 and 365')

  // ── Lists and free text
  const languages = list(input.languages, 5, 20)
  const badLang = languages.find((l) => !(LISTING_LANGUAGES as readonly string[]).includes(l))
  if (badLang) problems.push(`languages: "${badLang}" is not one of ${LISTING_LANGUAGES.join(', ')}`)
  const mapsLink = input.mapsLink ? clean(input.mapsLink, 500) : null
  let pin: { lat: number; lng: number } | null = null
  if (input.pin) {
    const la = Number(input.pin.lat), ln = Number(input.pin.lng)
    if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) problems.push('pin needs lat (-90 to 90) and lng (-180 to 180), for example from find_place')
    else pin = { lat: la, lng: ln }
  }
  // The pin wins; otherwise the link's own coordinates, when it has any.
  const coords = pin ?? (mapsLink ? parseMapsLink(mapsLink) : null)
  if (mapsLink && !/^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)\//i.test(mapsLink)) problems.push('mapsLink must be a Google Maps https link')

  // ── Option groups (only when given — an update that omits them keeps what is there)
  let groups: GroupWithOptions[] | null = null
  if (input.optionGroups) {
    if (input.optionGroups.length > 12) problems.push('at most 12 option groups')
    groups = input.optionGroups.slice(0, 12).map((g, gi) => {
      const name = clean(g?.name, 80)
      if (!name) problems.push(`optionGroups[${gi}].name is required`)
      const kind = g?.kind === 'extras' ? 'extras' : g?.kind === 'choice' ? 'choice' : null
      if (!kind) problems.push(`optionGroups[${gi}].kind must be "choice" (pick one, required) or "extras" (optional add-ons)`)
      const opts = Array.isArray(g?.options) ? g.options.slice(0, 40) : []
      if (kind === 'choice' && opts.length < 2) problems.push(`optionGroups[${gi}] is a choice and needs at least 2 options`)
      if (opts.length < 1) problems.push(`optionGroups[${gi}] needs at least 1 option`)
      const id = `g_${Date.now()}_${gi}${Math.random().toString(36).slice(2, 6)}`
      const byGuestsOk = guestPricesAllowed({ kind: g?.type == null ? null : String(g.type) })
      return {
        id, name, sortOrder: gi,
        ...(kind === 'extras' ? { required: false, minSelect: 0, maxSelect: 99, allowQuantity: true } : { required: true, minSelect: 1, maxSelect: 1, allowQuantity: false }),
        options: opts.map((o, oi) => {
          const oname = clean(o?.name, 80)
          if (!oname) problems.push(`optionGroups[${gi}].options[${oi}].name is required`)
          const p = o?.price == null ? 0 : int(o.price)
          if (Number.isNaN(p) || p < 0 || p > 100_000_000) problems.push(`optionGroups[${gi}].options[${oi}].price must be a whole number of XOF (0 = free)`)
          const mq = o?.maxQuantity == null ? 1 : int(o.maxQuantity)
          const pi = o?.peopleIncluded == null ? null : int(o.peopleIncluded)
          if (pi !== null && (Number.isNaN(pi) || pi < 1 || pi > 100)) problems.push(`optionGroups[${gi}].options[${oi}].peopleIncluded must be a whole number from 1 to 100`)
          const pmin = o?.peopleMin == null ? null : int(o.peopleMin), pmax = o?.peopleMax == null ? null : int(o.peopleMax)
          for (const [k, v] of [['peopleMin', pmin], ['peopleMax', pmax]] as const) if (v !== null && (Number.isNaN(v) || v < 1 || v > 100)) problems.push(`optionGroups[${gi}].options[${oi}].${k} must be a whole number from 1 to 100`)
          if (pmin !== null && pmax !== null && pmin > pmax) problems.push(`optionGroups[${gi}].options[${oi}]: peopleMin cannot be larger than peopleMax`)
          const isTable = g?.type === 'tables'
          if (!isTable && (pmin !== null || pmax !== null || o?.minimumSpend === true)) problems.push(`optionGroups[${gi}].options[${oi}]: peopleMin, peopleMax and minimumSpend belong to a tables set (type: "tables")`)
          const counted = g?.type === 'tables' || g?.type === 'tickets'
          const stock = o?.stock == null ? null : int(o.stock), outside = o?.soldOutside == null ? null : int(o.soldOutside)
          if (stock !== null && (Number.isNaN(stock) || stock < 0 || stock > 100_000)) problems.push(`optionGroups[${gi}].options[${oi}].stock must be a whole number, 0 or more`)
          if (outside !== null && (Number.isNaN(outside) || outside < 0)) problems.push(`optionGroups[${gi}].options[${oi}].soldOutside must be a whole number, 0 or more`)
          if ((stock !== null || outside !== null) && !counted) problems.push(`optionGroups[${gi}].options[${oi}]: stock belongs to a tickets or tables set`)
          if (outside !== null && stock === null) problems.push(`optionGroups[${gi}].options[${oi}]: soldOutside needs stock`)
          if (o?.soldOut === true && o?.hidden === true) problems.push(`optionGroups[${gi}].options[${oi}]: send soldOut or hidden, not both`)
          let until: Date | null = null
          if (o?.availableUntil) {
            // Dakar is UTC all year, so the wall-clock time IS the UTC time.
            if (!DATETIME.test(String(o.availableUntil))) problems.push(`optionGroups[${gi}].options[${oi}].availableUntil must be YYYY-MM-DDTHH:MM (Dakar time)`)
            else until = new Date(`${o.availableUntil}:00Z`)
          }
          // Price by number of guests: whole numbers, one row per party size.
          const rawRows = Array.isArray(o?.occupancyPrices) ? o.occupancyPrices : []
          const at = `optionGroups[${gi}].options[${oi}].occupancyPrices`
          if (rawRows.length > 20) problems.push(`${at}: at most 20 rows`)
          if (rawRows.length && !byGuestsOk) problems.push(`${at} cannot be used in a tickets, tables or extra_guests set: there the guests are what is bought`)
          rawRows.slice(0, 20).forEach((r, ri) => {
            const gs = int(r?.guests), pr = int(r?.price)
            if (Number.isNaN(gs) || gs < 1 || gs > 50 || Number.isNaN(pr) || pr < 0 || pr > 100_000_000) problems.push(`${at}[${ri}] needs whole numbers: guests (1 to 50) and price (0 or more, XOF)`)
          })
          if (new Set(rawRows.slice(0, 20).map((r) => int(r?.guests))).size !== Math.min(rawRows.length, 20)) problems.push(`${at} lists the same number of guests twice`)
          const byGuests = byGuestsOk ? cleanGuestPrices(rawRows.slice(0, 20)) : []
          return { groupId: id, name: oname, description: clean(o?.description, 300), img: null, gallery: [],
            // With a table, `price` is the smallest party's price (the "from" price).
            price: byGuests.length ? byGuests[0].price : Number.isNaN(p) ? 0 : p, occupancyPrices: byGuests.length ? byGuests : null,
            maxQuantityPerBooking: Number.isNaN(mq) || mq < 1 ? 1 : Math.min(mq, 99), sortOrder: oi,
            // Sold out is off sale too, so a build that does not read
            // `soldOut` hides it rather than selling it.
            active: !(o?.soldOut === true || o?.hidden === true), soldOut: o?.soldOut === true,
            ...(typeof o?.soldOnWebsite === 'boolean' ? { soldOnWebsite: o.soldOnWebsite } : {}),
            perNight: o?.perNight === true, availableUntil: until as unknown as Option['availableUntil'],
            ...stockFields({ stockPerNight: stock !== null && !Number.isNaN(stock) ? stock : null, soldOutside: outside !== null && !Number.isNaN(outside) ? outside : null }, counted),
            ...tableFields({ peopleIncluded: pi !== null && !Number.isNaN(pi) ? pi : null, peopleMin: pmin !== null && !Number.isNaN(pmin) ? pmin : null, peopleMax: pmax !== null && !Number.isNaN(pmax) ? pmax : null, minimumSpend: o?.minimumSpend === true }, isTable) }
        }),
      }
    })
    // Cheapest first inside each set: the order guests see (Eric, Dec 4, item 16).
    groups = groups.map((g) => ({ ...g, options: cheapestFirst(g.options).map((o, i) => ({ ...o, sortOrder: i })) }))
    input.optionGroups.slice(0, 12).forEach((g, gi) => {
      const type = g?.type == null ? null : String(g.type)
      if (type && !(SET_TYPES as string[]).includes(type)) problems.push(`optionGroups[${gi}].type must be one of ${SET_TYPES.join(', ')}, or left out`)
      else if (type && g?.kind !== 'extras') problems.push(`optionGroups[${gi}].type "${type}" needs kind "extras"`)
      else if (groups) groups[gi] = { ...groups[gi], kind: type as OptionGroupKind | null }
    })
  }

  // ── Fields added with the Dec 2026 editor (seasons, prices by guests, age, coming soon)
  const paidOption = groups ? groups.some((g) => g.options.some((o) => optionHasPrice(o))) : !!existing?.hasPaidOption
  if (isPaid && basePrice === 0 && !paidOption) problems.push('a paid listing needs a price above 0 (XOF), or at least one option with a price; use mode "reservation" for free bookings')
  const minAge = input.minAge == null ? null : int(input.minAge)
  if (minAge !== null && (Number.isNaN(minAge) || minAge < 0 || minAge > 99)) problems.push('minAge must be a whole number, for example 18')
  const seasonalPrices = (Array.isArray(input.seasonalPrices) ? input.seasonalPrices.slice(0, 12) : []).map((s, i) => {
    const price = int(s?.price)
    if (!MMDD.test(String(s?.start)) || !MMDD.test(String(s?.end))) problems.push(`seasonalPrices[${i}].start and .end must be MM-DD`)
    if (Number.isNaN(price) || price <= 0) problems.push(`seasonalPrices[${i}].price must be a whole number of XOF above 0`)
    return { name: clean(s?.name, 60), start: String(s?.start), end: String(s?.end), price }
  })
  const occupancyPrices = (Array.isArray(input.occupancyPrices) ? input.occupancyPrices.slice(0, 20) : []).map((r, i) => {
    const guests = int(r?.guests), price = int(r?.price)
    if (Number.isNaN(guests) || guests < 1 || Number.isNaN(price) || price <= 0) problems.push(`occupancyPrices[${i}] needs whole numbers: guests (1 or more) and price (above 0)`)
    return { guests, price }
  }).sort((a, b) => a.guests - b.guests)
  if (!isPaid && (seasonalPrices.length || occupancyPrices.length)) problems.push('seasonalPrices and occupancyPrices only apply to paid listings')
  if (problems.length) return { ok: false, problems }

  const optionGroups: OptionGroup[] = groups ? groups.map(({ options: _o, ...g }) => { void _o; return { ...g, kind: g.kind ?? null } }) : (existing?.optionGroups ?? [])
  const scheduleType: Experience['scheduleType'] = isOneTime ? 'one_time' : 'ongoing'
  const appHours = availabilityFromSchedule(scheduleType, schedule)
  const data: Partial<Experience> = {
    providerId: refs.company.providerId, companyId: refs.company.id, provider: refs.company.name || '',
    title, description: clean(input.description, 4000), location: clean(input.location, 200),
    mainCategory: main, subcategory: sub as Experience['subcategory'], category: legacyCategoryFor(main, sub), city,
    // The pin follows the link when the link carries coordinates. A short
    // link (maps.app.goo.gl) carries none: the stored pin is then left alone
    // instead of being cleared, as it used to be on every connector edit.
    mapsLink: mapsLink ?? (pin ? mapsLinkFor(pin.lat, pin.lng) : null),
    ...(coords ? { lat: coords.lat, lng: coords.lng } : mapsLink ? {} : { lat: null, lng: null }),
    whatsapp: whatsappNumber(refs.company.whatsapp) || null,
    mode, price: basePrice, priceUnit, currency: isPaid || paidOption ? 'XOF' : null,
    confirmationType,
    cancellationPolicy: { tier, customNotes: input.cancellationNote === undefined ? (existing?.customNotes ?? null) : (clean(input.cancellationNote, 300) || null), policyVersion: 'v1' },
    allowOthersJoining: input.othersCanJoin !== false,
    private: input.private === true, allowRecurring: input.recurring === true,
    invitedPhones: input.private === true ? [...new Set((Array.isArray(input.invitedPhones) ? input.invitedPhones : []).map((v) => String(v).replace(/[^\d+]/g, '')).filter((v) => /^\+?\d{7,15}$/.test(v)).map((v) => (v.startsWith('+') ? v : `+${v}`)))].slice(0, 500) : [],
    comingSoon: input.comingSoon === true, priceOnRequest, minAge: minAge && minAge > 0 ? minAge : null, womenOnly: input.womenOnly === true,
    seasonalPrices: isPaid ? seasonalPrices : [], occupancyPrices: isPaid ? occupancyPrices : [],
    cancelDeadlineHours: refs.tierHours[tier] ?? DEFAULT_TIER_HOURS[tier],
    scheduleType, eventDate: eventDate as unknown as Experience['eventDate'], eventEnd: eventEnd as unknown as Experience['eventEnd'], schedule,
    ...(appHours ?? {}),
    ...(isStay ? { checkInTime: input.checkInTime ?? '15:00', checkOutTime: input.checkOutTime ?? '11:00', minNights: minNights ?? 1 } : {}),
    optionGroups,
    minGuests, maxGuests, guests: `${minGuests}–${maxGuests}`,
    includes: list(input.includes, 30, 160), highlights: list(input.highlights, 12, 160), excludes: list(input.excludes, 30, 160),
    languages, dressCode: input.dressCode ? clean(input.dressCode, 160) : null,
    duration: '', durationValue: null, durationUnit: null,
  }
  return { ok: true, data, groups }
}

/** What stops a listing from going live — the editor's own publish blockers, plus the basics. */
export function publishBlockers(e: Partial<Experience>): string[] {
  return [
    !e.title && 'title',
    !e.mainCategory && !e.category && 'category',
    !e.city && 'city',
    // A paid listing with a base price of 0 is priced by its options; a
    // coming-soon listing needs no price yet.
    e.mode === 'paid' && e.price == null && !e.comingSoon && 'price',
    !e.img && 'main photo (add it in the dashboard)',
    !e.mapsLink && 'Google Maps link',
    !e.cancellationPolicy?.tier && 'cancellation policy',
  ].filter(Boolean) as string[]
}

/** The connector-shaped view of a stored listing: what `get_listing` returns
 *  and what an update starts from. */
export function inputFromExisting(e: Partial<Experience>, options: Option[]): ListingInput {
  const toDate = (v: unknown): Date | null => {
    const t = v as { toDate?: () => Date } | null
    if (t && typeof t.toDate === 'function') return t.toDate()
    return v instanceof Date ? v : null
  }
  const hhmm = (d: Date | null) => (d ? d.toISOString().slice(11, 16) : undefined)
  const stamp = (v: unknown) => { const d = toDate(v); return d ? d.toISOString().slice(0, 16) : null }
  const ev = toDate(e.eventDate), evEnd = toDate(e.eventEnd)
  const cls = isMainCategoryId(e.mainCategory) ? { main: e.mainCategory, sub: e.subcategory ?? null } : classifyListing({ category: e.category, title: e.title, tag: e.tag })
  const h = e.schedule?.hours
  return {
    title: e.title, description: e.description, mainCategory: cls.main, subcategory: cls.sub, city: e.city, location: e.location, mapsLink: e.mapsLink ?? null,
    pin: typeof e.lat === 'number' && typeof e.lng === 'number' ? { lat: e.lat, lng: e.lng } : null,
    mode: e.mode, price: e.price ?? null, priceUnit: e.priceUnit, confirmationType: e.confirmationType,
    cancellationTier: e.cancellationPolicy?.tier, cancellationNote: e.cancellationPolicy?.customNotes ?? null,
    othersCanJoin: e.allowOthersJoining !== false, ...(e.private ? { private: true, invitedPhones: e.invitedPhones ?? [] } : {}), ...(e.allowRecurring ? { recurring: true } : {}),
    comingSoon: !!e.comingSoon, minAge: e.minAge ?? null, priceOnRequest: !!e.priceOnRequest, ...(e.womenOnly ? { womenOnly: true } : {}),
    occupancyPrices: (e.occupancyPrices ?? []).map((r) => ({ guests: r.guests, price: r.price })),
    seasonalPrices: (e.seasonalPrices ?? []).map((s) => ({ name: s.name, start: s.start, end: s.end, price: s.price })),
    minGuests: e.minGuests, maxGuests: e.maxGuests,
    event: e.scheduleType === 'one_time' && ev ? { date: ev.toISOString().slice(0, 10), start: hhmm(ev), end: hhmm(evEnd) } : null,
    hours: e.scheduleType !== 'one_time' && h?.same ? { open: h.same.open, close: h.same.close, ...(e.schedule?.days?.length ? { days: e.schedule.days } : {}), ...(h.byDay && Object.keys(h.byDay).length ? { byDay: h.byDay as Record<string, { open: string; close: string } | null> } : {}) }
      : null,
    checkInTime: e.checkInTime ?? null, checkOutTime: e.checkOutTime ?? null, minNights: e.minNights ?? null,
    includes: e.includes ?? [], highlights: e.highlights ?? [], excludes: e.excludes ?? [], languages: e.languages ?? [], dressCode: e.dressCode ?? null,
    optionGroups: (e.optionGroups ?? []).map((g) => ({
      name: g.name, kind: g.required ? 'choice' as const : 'extras' as const, ...(g.kind ? { type: g.kind } : {}),
      options: options.filter((o) => o.groupId === g.id).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .map((o) => ({ name: o.name, price: o.price, ...(o.description ? { description: o.description } : {}), ...(o.maxQuantityPerBooking > 1 ? { maxQuantity: o.maxQuantityPerBooking } : {}),
          ...(o.perNight ? { perNight: true } : {}), ...(o.availableUntil ? { availableUntil: stamp(o.availableUntil) } : {}), ...(o.peopleIncluded ? { peopleIncluded: o.peopleIncluded } : {}),
          ...(o.peopleMin && o.peopleMax ? { peopleMin: o.peopleMin, peopleMax: o.peopleMax } : {}), ...(o.minimumSpend ? { minimumSpend: true } : {}),
          ...(o.stockPerNight != null ? { stock: o.stockPerNight, ...(o.soldOutside ? { soldOutside: o.soldOutside } : {}) } : {}),
          ...(o.soldOut ? { soldOut: true } : o.active === false ? { hidden: true } : {}),
          ...(o.soldOnWebsite === false ? { soldOnWebsite: false } : {}),
          ...(o.occupancyPrices?.length ? { occupancyPrices: o.occupancyPrices.map((r) => ({ guests: r.guests, price: r.price })) } : {}) })),
    })),
  }
}
