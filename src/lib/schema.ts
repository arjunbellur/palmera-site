// ─────────────────────────────────────────────────────────────────────────
// PALMERA SHARED FIRESTORE SCHEMA — v3.2
// Provider → Company → Experience(Listing) → Option, plus admin config.
//
// The dashboard AUTHORS `experiences`; the customer app (Samson) READS it — one
// shared contract. This file is the single source of truth for the document
// shapes both the data layer (firestore.ts) and the migration script build to.
//
// v3.2 = v3.1 + priceUnit, experiences languages/excludes/dressCode,
//        companies businessType/logo/operations, and migrationArchive.
// Full spec: the ratified plan + memory `schema-v3.1` (now v3.2).
// ─────────────────────────────────────────────────────────────────────────
import type { Timestamp } from 'firebase/firestore'
import type { MainCategoryId, SubcategoryId } from './categories'

/** Firestore Timestamp on read; may be a server sentinel on write. */
type TS = Timestamp

export const COLLECTIONS = {
  providers: 'providers',
  companies: 'companies',
  experiences: 'experiences',
  config: 'config',
  countersignatures: 'countersignatures',
  migrationArchive: 'migrationArchive',
  // v3.3 — money & reservations layer. Bookings originate in the customer app
  // (Samson) and are the CANONICAL contract below; the dashboard reads them and
  // derives ledger + payouts. All three are provider/company-anchored for rules.
  bookings: 'bookings',
  eventOrders: 'event_orders',
  ledger: 'ledger',
  payouts: 'payouts',
} as const

// Subcollection / well-known doc ids
export const SUB = {
  privateAdmin: { col: 'private', doc: 'admin' },
  privatePayout: { col: 'private', doc: 'payout' },
  options: 'options',
} as const

export const CONFIG_DOCS = {
  markets: 'markets',
  categories: 'categories',
  policies: 'policies',
  featured: 'featured',
} as const

// ══════════════════════════════════════════════════════════════════════════
// providers/{uid} — the person/account. Signs the agreement. App never reads.
// ══════════════════════════════════════════════════════════════════════════
export interface Signoff {
  signedAt: string
  signedBy: string
  typedSignature: string
  signatoryRole: string
  agreementVersion: string
  businessName: string
}

export interface Provider {
  uid: string
  email: string
  fullName: string
  role: string
  primaryPhone: string
  whatsapp: string
  country: string                 // ISO alpha-2
  logo: string | null             // provider-level mark/avatar (distinct from company.logo)
  /** Notification switches. Absent = on. `bookings` is the booking EMAILS,
   *  `whatsapp` the booking alerts on WhatsApp (sent to `alertWhatsApp`'s
   *  number). `lang`: the language both are written in (Settings →
   *  Notifications); absent = French. */
  notificationPrefs?: { bookings?: boolean; whatsapp?: boolean; payouts?: boolean; marketing?: boolean; lang?: 'fr' | 'en' }
  /** The language this partner's dashboard last opened in (their device's,
   *  or the one they switched to). Emails and WhatsApp use it when no
   *  language is set in notificationPrefs. */
  deviceLang?: 'fr' | 'en'
  onboardingStage: 'registered' | 'active' | 'complete'
  signoff: Signoff | null         // create-once, immutable; one agreement covers all companies
  /** The portal's guided tour was finished or skipped (dashboard-only; the
   *  tour shows once until this is set). */
  tourCompletedAt?: TS | Date | null
  /** Set when a Palmera admin created this partner on their behalf
   *  (2026-12-01, additive): 'admin' from the dashboard, 'ai_connector' from
   *  an assistant. Absent = the partner signed up themselves. `email` may be
   *  '' on such a doc until an admin adds the login email. */
  createdVia?: string
  createdByEmail?: string
  createdAt: TS
  updatedAt: TS
}

/** providers/{uid}/private/admin — provider reads, admin writes. */
export interface ProviderPrivateAdmin {
  status: 'active' | 'suspended'
}

// ══════════════════════════════════════════════════════════════════════════
// companies/{companyId} — a business owned by a provider. Own commission window.
// ══════════════════════════════════════════════════════════════════════════
export type CompletenessKey = 'profile' | 'listings' | 'photos' | 'operations' | 'documents' | 'payouts'

export interface Company {
  id?: string
  providerId: string              // FK → providers/{uid}; immutable
  name: string                    // trading/display name → experiences.provider
  /** Lower-cased `name`, derived on every save (2026-10-25). The app's
   *  `publicCompanies` lookup and its own queries match on this field. */
  nameLower?: string
  legalName: string
  businessType: string            // v3.2 (from old partner doc)
  category: string                // config/categories id; default for its experiences
  /** App main categories this business operates in (2026-10-25, additive,
   *  dashboard-only — the app files by each LISTING's pair, never by this).
   *  A hotel with a restaurant and a spa is `['stay','dining','sports_wellness']`;
   *  the editor suggests these first when the partner files a new listing. */
  categories?: MainCategoryId[]
  city: string                    // config/markets id; must be enabled
  address: string
  mapsLink: string | null
  websiteOrSocial: string | null
  phone: string
  whatsapp: string
  /** Jordan/ChatGPT #28 (2026-08-22, additive): fuller public profile. */
  email?: string | null           // business contact email (not the login)
  instagram?: string | null       // handle or URL
  /** Dec 19 #44: the whole business is women only; copied onto every listing as `womenOnly`. */
  womenOnly?: boolean | null
  /** Dec 21 #59: the dashboard tabs a Manager sees (paths). Absent = reservations, listings, team. */
  managerPages?: string[] | null
  /** Dec 22 #79: other businesses to recommend after a booking (admin). */
  linkedCompanyIds?: string[] | null
  tiktok?: string | null          // handle or URL
  description?: string | null     // short public blurb, shown on the app's company card
  logo: string | null             // v3.2 (from old photos.providerLogo)
  /** Jordan (Dec 10): a business with several places. A listing picks one
   *  (`Experience.locationId`). Empty or absent = one place, as before. */
  locations?: CompanyLocation[] | null
  heroPhoto: string | null        // company hero/banner (old photos.heroPhoto — had no v3.2 home)
  gallery: string[]               // company-level gallery (old photos.gallery — had no v3.2 home)
  operations: Record<string, unknown> | null // v3.2 (old operations{} wholesale; app ignores)
  completeness: Partial<Record<CompletenessKey, boolean>>
  activatedAt: TS | null          // admin-only; starts THIS company's 12-mo 10% window
  active: boolean                 // admin-only kill switch
  /** Set when an admin created this business for the partner (2026-12-01, additive). */
  createdVia?: string
  createdAt: TS
  updatedAt: TS
}

export interface PayoutVerification {
  verified: boolean
  recipientHash: string
}

/**
 * companies/{companyId}/private/payout — the PARTNER's own payout details,
 * entered by them in dashboard Settings (Jordan: "biggest omission"). Owner
 * read/write, admin read. Mobile-money numbers / bank references only — never
 * card numbers or credentials. Distinct from private/admin (admin-only).
 */
export interface CompanyPayoutProfile {
  method: 'wave' | 'orange_money' | 'bank_transfer'
  accountName: string             // account holder / registered name
  phone: string | null            // mobile money number (wave / orange_money)
  bankName: string | null         // bank_transfer only
  accountRef: string | null       // IBAN / account number reference
  updatedAt: TS
}

/** companies/{companyId}/private/admin — provider reads own rate, admin writes. */
export interface CompanyPrivateAdmin {
  commissionRate: number          // e.g. 0.10 during this company's window
  /** Dec 21 #78: a listing's own rate, by listing id. Kept here, not on the
   *  listing, because a published listing is public. Absent = commissionRate. */
  experienceRates?: Record<string, number> | null
  /** Dec 28 #101: the business sees what the client paid on each booking, and
   *  the commission once, on the total, at cash-out. It changes what is shown,
   *  never the amounts on the booking. Kept here because only an admin may
   *  write this document; the business can read it. */
  commissionAtCashout?: boolean | null
  payoutMethod: string | null     // OPEN vocab (paydunya|paystack|wave|orange_money|bank_transfer|…)
  payoutConfig: Record<string, unknown> | null   // never raw credentials; deferred
  payoutVerification: PayoutVerification | null   // deferred
}

// ══════════════════════════════════════════════════════════════════════════
// experiences/{id} — the shared listing. Dashboard authors, app reads.
// ══════════════════════════════════════════════════════════════════════════
export type ExperienceMode = 'paid' | 'reservation'
export type PriceUnit = 'flat' | 'per_person'        // v3.2
export type ConfirmationType = 'instant' | 'provider_confirmed'
export type ScheduleType = 'one_time' | 'ongoing' | 'scheduled'
export type ExperienceStatus = 'draft' | 'pending_review' | 'published' | 'unpublished' | 'archived'
// Jordan's final call (2026-08-23): four free-cancellation windows — 24h,
// 48h, 3 days, 5 days. OUTSIDE the window: full refund. INSIDE: no refund
// (the business is paid in full, commission applies). Tier ids are stable
// labels; the hours live in config/policies and are denormalized onto each
// listing as cancelDeadlineHours.
// Dec 3 (Jordan): hotels need longer windows — 7, 14 and 30 days added.
// Dec 4 (Eric): 'non_refundable' — never refunded (party tickets). Its window
// is 876000 h (100 years) so every app build and the payment server, which
// all compare hours before the start, refuse a refund.
export type CancellationTier = 'flexible' | 'moderate' | 'strict' | 'firm' | 'week' | 'two_weeks' | 'month' | 'non_refundable'
/** Free-cancellation hours per tier when config/policies has no entry for it. */
export const DEFAULT_TIER_HOURS: Record<CancellationTier, number> = {
  flexible: 24, moderate: 48, strict: 72, firm: 120, week: 168, two_weeks: 336, month: 720, non_refundable: 876000,
}

/** Seasonal pricing (Jordan, Dec 3): a yearly date range with its own price.
 *  `start` / `end` are "MM-DD", both days included; a range may wrap the new
 *  year (12-15 to 01-05). A night (or the day, for a non-stay) inside a range
 *  costs `price` instead of the base price; the first matching range wins.
 *  The apps and the payment server apply the same rule. */
export interface SeasonalPrice {
  name: string
  start: string
  end: string
  price: number
}

export interface CancellationPolicy {
  tier: CancellationTier
  customNotes: string | null
  policyVersion: string
}

/** "HH:MM" 24h strings. */
export interface HoursRange { open: string; close: string }

export interface Schedule {
  /** Days the listing is bookable: 'Mon'…'Sun'. Empty/absent = every day. */
  days?: string[]
  /** Bookable hours (2026-08-23 — replaces duration + free-text start
   *  times). `same` applies to every open day unless `byDay` overrides it.
   *  The guest picks a START time inside these hours; what they get (2h vs
   *  4h, 60 vs 90 min) is a required choice on the listing, never a
   *  listing-level duration. */
  hours?: { same: HoursRange; byDay?: Partial<Record<string, HoursRange | null>> } | null
  /** @deprecated free-text start times — no longer written; older docs only */
  timeSlots?: string[]
  leadTime?: string
  blackoutDates?: string
  advanceBookingDays?: string
}

/** Eric (Dec 4): what an option set is. The apps give each its own section:
 *  'tickets' — ticket types, each with a quantity; the tickets bought are the party.
 *  'tables'  — VIP tables, entry included for `peopleIncluded` people each.
 *  'bottles' — bottle packages (ordinary extras with their own heading).
 *  'extra_guests' — extra people by age band, usually `perNight` on a stay.
 *  null — an ordinary choice / extras set. */
export type OptionGroupKind = 'tickets' | 'tables' | 'bottles' | 'extra_guests'

export interface OptionGroup {
  id: string
  name: string
  required: boolean
  minSelect: number
  maxSelect: number
  allowQuantity: boolean
  sortOrder: number
  kind?: OptionGroupKind | null
  /** The name in French; `nameFrSrc` is the name it was translated from. */
  nameFr?: string | null
  nameFrSrc?: string | null
}

export interface Experience {
  id?: string
  providerId: string              // required, immutable — security anchor
  companyId: string               // required, immutable — commission = this company's window
  mode: ExperienceMode
  price: number | null            // BASE, tax-inclusive int; >0 iff paid; null iff reservation
  priceUnit: PriceUnit            // v3.2 — how BASE price applies
  /** The business's booking WhatsApp, "+221…", copied from its company on
   *  every save (Eric, Dec 4). The apps' Message button reads it from here. */
  whatsapp?: string | null
  /** Seasonal pricing (Jordan, Dec 3) — see SeasonalPrice. */
  seasonalPrices?: SeasonalPrice[] | null
  // ── Eric, Dec 4 (all optional; the apps ignore what is absent) ──
  /** P1-5: listed with a "Coming soon" label; booking is off. */
  comingSoon?: boolean | null
  /** P3-3: minimum age (18 → "18+" badge and a confirm step in the app). */
  minAge?: number | null
  /** P3-5: no public price. mode is 'reservation'; the guest's booking is a
   *  price request the partner answers ("priceRequest: true" on the booking). */
  priceOnRequest?: boolean | null
  // ── Jordan, Dec 10 (all optional and additive) ──
  /** Which of the business's locations this listing is at
   *  (`companies.locations[].id`), with its name copied here for the apps. */
  locationId?: string | null
  locationName?: string | null
  /** A private event: shown only to the people invited (`invitedPhones`,
   *  +country form) and to anyone opening its direct link. */
  private?: boolean | null
  invitedPhones?: string[] | null
  /** Jordan, Dec 16 #11: members invited by picking them from the business's
   *  past guests (app user uids). Same meaning as `invitedPhones`. */
  invitedUids?: string[] | null
  /** Jordan, Dec 16 #5 (stays): the room can be booked for the day, without
   *  a night: arrive from `from`, leave by `until` ("18:00"). `prices` uses
   *  the same pick rule as `occupancyPrices` (the row for that party, else
   *  the next larger, else the largest). Null = no day use. */
  dayUse?: { from: string; until: string; prices: { guests: number; price: number }[] } | null
  /** Jordan, Dec 14: hide the total number of people going; the apps then
   *  show only the member's own friends who are going. Set by Palmera
   *  (admin or connector). Absent / false = the total shows. */
  hideGoingCount?: boolean | null
  /** Jordan, Dec 14: guests with a booking can buy more options and extras
   *  during the event ("Order"). Set by Palmera. Orders: `event_orders`. */
  orderAtEvent?: boolean | null
  /** The guest may book this as a repeating booking (weekly class…). */
  allowRecurring?: boolean | null
  /** Dec 7 checklist: "Women only" badge and filter in the apps. */
  womenOnly?: boolean | null
  /** Jordan, Dec 17 Night #28: once no free option is left, a booking must
   *  hold a ticket or an option with entry. Unset = the app's default (on
   *  for a listing with a tickets set); false = off. */
  requireTicketWhenNoFree?: boolean | null
  /** Dec 17 Night #30: Palmera runs it. The palm logo on the card. */
  palmeraCurated?: boolean | null
  /** Dec 21 #55: a one-off event shown on palmeraexp.com. Admin only. */
  webCheckout?: boolean | null
  /** Dec 28 #103: where the listing shows. Missing = the app, and the website
   *  when `webCheckout` is on. 'website' = the apps and every push must leave
   *  it out. Saved together with `webCheckout` (listing-window.ts). */
  shownOn?: 'app' | 'website' | 'both' | null
  /** Dec 29 #109: when the job unpublished this past event. Null once a
   *  person publishes it again. */
  takenDownAt?: TS | Date | null
  /** The takedown time a person overrode by publishing the past event again. */
  takedownSkippedAt?: TS | Date | null
  /** Dec 28 #95: photos for palmeraexp.com only; the apps never show them.
   *  Phone falls back to desktop, desktop to the main photo. */
  webPhoto?: string | null
  webPhotoPhone?: string | null
  /** Dec 21 #64: the venue's table plan, an image. */
  tablePlanUrl?: string | null
  /** Dec 21 #69: only these members see the listing (uids). Null = everyone. */
  visibleTo?: string[] | null
  /** A demo listing (Jordan, Dec 21 #61): bookable and scannable from its
   *  link only; the apps must never show it or push about it. Admin only. */
  demo?: boolean | null
  /** URGENT Dec 18 #38: every guest on the booking must be a Palmera member
   *  the booker added. Options can also set it one by one. */
  guestsMustBeMembers?: boolean | null
  /** Dec 7 checklist: spots per date; the apps show "Spots left". */
  totalSpots?: number | null
  /** Push followers / savers each time spots left drops by this (default 20). */
  spotsAlertEvery?: number | null
  /** The description in the other language. The apps show
   *  `descriptionI18n[lang]` when present, else `description`. */
  descriptionI18n?: { en?: string; fr?: string } | null
  /** French texts the apps show to members reading in French. Left empty, the
   *  app's server fills them after a save. `i18nAuto.fields` lists the ones a
   *  machine wrote; a field not listed was typed by a person and is kept. */
  titleFr?: string | null
  includesFr?: string[] | null
  highlightsFr?: string[] | null
  i18nAuto?: { fields?: string[] } | null
  /** Option sets (ids) whose `nameFr` a machine wrote. */
  groupsFrAuto?: string[] | null
  /** P3-6: nightly room price by number of guests (adults and children),
   *  replacing `price` for that party size. A season adds its difference
   *  from `price` on top. */
  occupancyPrices?: { guests: number; price: number }[] | null
  currency: string | null         // 'XOF' at launch; required if paid or any paid option
  confirmationType: ConfirmationType
  cancellationPolicy: CancellationPolicy
  /** Resolved free-cancellation window in HOURS before `scheduledFor`,
   *  denormalized from config/policies[tier] at save (2026-08-22, additive).
   *  The app reads THIS to decide refund eligibility — no config join. */
  cancelDeadlineHours?: number | null
  /** 'ongoing' = bookable hours (default for every category), 'one_time' =
   *  a dated event. 'scheduled' is legacy (old listings) and reads as
   *  'ongoing' with `schedule.days`. */
  scheduleType: ScheduleType
  eventDate: TS | null            // event START (required iff one_time)
  eventEnd?: TS | null            // event END (2026-08-23, additive)
  /** Stays (hotels, villas): check-in / check-out times + minimum nights.
   *  Replaces any notion of duration for lodging. */
  checkInTime?: string | null     // "15:00"
  checkOutTime?: string | null    // "11:00"
  minNights?: number | null
  schedule: Schedule | null
  /** App-shaped mirror of `schedule` (derived on save by the dashboard —
   *  see src/lib/availability.ts). The app reads THESE; we never read them. */
  availability?: Record<string, { open: string; close: string } | { closed: true }>
  closedDays?: string[]
  optionGroups: OptionGroup[]     // [] = simple experience
  title: string
  location: string
  category: string                // config id; defaults from company; overridable; enabled
  /** App taxonomy (iOS 1.55 / Android 3.3, 2026-10-25, additive). The app
   *  files a listing by `mainCategory` + `subcategory` when present and
   *  otherwise derives them from `category` + title keywords (see
   *  src/lib/categories.ts, a port of its classifier). The dashboard writes
   *  all three: the pair the partner chose and the legacy `category` the
   *  pair maps to, because Android 3.3 still places by `category` alone. */
  mainCategory?: MainCategoryId | null
  subcategory?: SubcategoryId | null
  city: string                    // config id; enabled only
  mapsLink: string | null         // Google Maps link — what the PARTNER enters; required at publish
  // Menu attachment (PDF or image), optional. The apps show a Menu button on
  // dining and nightlife listings only (see takesMenu in categories.ts), so
  // the editor and the AI connector's set_listing_menu offer it only there.
  menuUrl?: string | null
  menuType?: 'pdf' | 'image' | null
  /** Jordan (Dec 10): more than one menu (food, drinks). `menuUrl` /
   *  `menuType` stay written as the FIRST one, for builds that read one. */
  menus?: { label: string; url: string; type: 'pdf' | 'image' }[] | null
  /** Jordan (Dec 10): `false` hides the "others joining" counter at
   *  checkout for this listing. Absent or true = shown, as today. */
  allowOthersJoining?: boolean | null
  lat: number | null              // the app's map pin: set with the pin picker, or read from mapsLink when it carries coordinates. The apps never read mapsLink.
  lng: number | null
  /** REMOVED as a concept (Jordan, 2026-08-23). A listing has no duration —
   *  it has bookable hours / check-in–out / an event window, and the
   *  length of what a guest gets is a required CHOICE on the listing
   *  (2h / 4h, 60 / 90 min). The dashboard no longer writes any of these;
   *  older docs may still carry values. */
  duration?: string
  durationValue?: number | null
  durationUnit?: 'minutes' | 'hours' | 'days' | 'nights' | null
  guests: string                  // derived from min/maxGuests
  minGuests: number
  maxGuests: number
  img: string                     // LISTING hero; required at publish
  gallery: string[]
  provider: string                // display = company.name (derived / fanout)
  description: string
  includes: string[]
  highlights: string[]
  languages: string[]             // v3.2, optional
  excludes: string[]              // v3.2, optional
  dressCode: string | null        // v3.2, optional
  tag: string | null              // admin-only curation badge
  active: boolean                 // always == (status == 'published')
  status: ExperienceStatus        // 'published' admin-only; 'archived' terminal once booked
  rating: number                  // server-only
  reviews: number                 // server-only
  needsReview?: string[]          // transient (migration): e.g. ['cancellationTier','photos','coords']
  /** 'ai_connector' when the listing was created through /api/mcp (2026-11-23,
   *  additive, dashboard-only — the app ignores it). Absent = made in the dashboard. */
  createdVia?: string
  createdAt: TS
  updatedAt: TS
}

/** experiences/{id}/options/{optionId} */
export interface Option {
  id?: string
  groupId: string                 // → parent optionGroups.id
  name: string
  description: string
  /** In French; same rule as the listing's `titleFr`. */
  nameFr?: string | null
  descriptionFr?: string | null
  i18nAuto?: { fields?: string[] } | null
  img: string | null              // v3.2 main/thumbnail
  gallery: string[]               // v3.2
  price: number                   // 0 = free; additive; tax-inclusive
  maxQuantityPerBooking: number   // default 1
  active: boolean
  sortOrder: number
  /** Eric (Dec 4) P1-7: charged once per night of a stay (× nights), not once per booking. */
  perNight?: boolean | null
  /** Eric (Dec 4) P1-2: the option disappears from the app at this moment
   *  (an early bird ticket). The payment server refuses it after. */
  availableUntil?: TS | null
  /** Eric (Dec 4) P1-3: people a table includes (entry included). */
  peopleIncluded?: number | null
  // ── Jordan, Dec 10 Part 3 (Seven's tables). All optional and additive. ──
  /** How many of this option can be sold for one night (one date). Null =
   *  no limit. The payment server counts what is booked and refuses past it. */
  stockPerNight?: number | null
  /** Of that stock, how many the venue sold elsewhere (door, phone). Taken
   *  off what is left. For a dated event only: the listing is one night. */
  soldOutside?: number | null
  /** Sold out by hand: still on the listing, greyed, not bookable. Written
   *  together with `active: false`, so an app build that does not read this
   *  yet simply hides the option instead of selling it. `active: false`
   *  WITHOUT `soldOut` means hidden (a table type switched off for now). */
  soldOut?: boolean | null
  /** A table's party range ("9 to 12 people"). `peopleIncluded` keeps the
   *  maximum, for builds that read one number. */
  peopleMin?: number | null
  peopleMax?: number | null
  /** The table's price is a minimum spend: paid in full up front and
   *  credited at the venue. A label on the listing and at checkout. */
  minimumSpend?: boolean | null
  /** Eric (Dec 6): the option's price by number of guests, like a hotel
   *  rate card (half board +10,000 for 1 guest, +20,000 for 2). Same shape and
   *  same pick rule as the listing's `occupancyPrices`: the row for exactly
   *  that party, else the next larger, else the largest. When set, `price`
   *  holds the smallest party's price. Never on tickets / tables /
   *  extra_guests sets. Honours `perNight`. */
  occupancyPrices?: { guests: number; price: number }[] | null
  /** Jordan, Dec 16 #4: on an "extra guests" option (a child), a price that
   *  follows the meal plan the booking picked. `optionId` is the meal-plan
   *  option; `plan` is its name, kept for display and as a fallback match.
   *  No row for the chosen plan = `price`. Honours `perNight`. */
  pricesByPlan?: { optionId: string | null; plan: string; price: number }[] | null
  // ── Jordan, Dec 17 to Dec 19. All optional and additive. ──
  /** Wristband the door gives for this option: 'white' | 'blue' | 'gold', or
   *  a colour the business typed. Shown big on every ticket scan. */
  wristband?: string | null
  /** The option covers entry: no separate entry ticket needed. */
  entryIncluded?: boolean | null   // null = the apps' default (tables include entry)
  /** An add-on that only exists with a table (extra guest at a VIP table). */
  requiresTable?: boolean | null
  /** Every person on this option must be a Palmera member added to the
   *  booking: quantity can never exceed the member plus friends added. */
  guestsMustBeMembers?: boolean | null
  /** How many are on sale at a time; the next is released when one sells.
   *  Null or 0 = all of the stock shows. */
  releaseBatch?: number | null
  /** Sales paused by hand: shows as sold out, nothing is lost. */
  salesPaused?: boolean | null
  /** Dec 28 #102: false = sold in the app only, never on palmeraexp.com. */
  soldOnWebsite?: boolean | null
  /** A table's bottles: the guest picks from `bottles`, or `bottles` is the
   *  fixed set. `bottlesIncluded` = how many the table includes. */
  bottleMode?: 'guest_picks' | 'set' | null
  bottles?: string[] | null
  bottlesIncluded?: number | null
  /** Dec 21 #58: sold only inside "Add to booking", to a guest who holds a
   *  booking on one of these listings in these dates (YYYY-MM-DD, inclusive).
   *  Such an option is always stored `active: false`, so an app or server
   *  that does not know the field never sells it to everyone. */
  addOnOnly?: { listingIds: string[]; from?: string | null; to?: string | null } | null
  /** Dec 21 #64: a table's colour on the plan, #RRGGBB. */
  color?: string | null
  /** Dec 22 #83: the numbers of this table type, and their place on the plan (0 to 1). */
  tableNumbers?: string[] | null
  tableSpots?: { number: string; x: number; y: number }[] | null
  /** Dec 21 #67: shown as sold out, still visible, from this moment. */
  soldOutAt?: TS | null
  /** Dec 21 #72: a free ticket allowed up to 2 per paying ticket. */
  withPayingAdult?: boolean | null
}

// ══════════════════════════════════════════════════════════════════════════
// config/* — admin-owned reference data; all clients read; never hard-coded.
// ══════════════════════════════════════════════════════════════════════════
export interface MarketsConfig {
  cities: { id: string; name: string; country: string; enabled: boolean }[]
}
export interface CategoriesConfig {
  categories: { id: string; name: string; enabled: boolean }[]
}
/** config/featured — admin-chosen "Featured tonight" hero per market.
 *  Keys are market ids (config/markets cities[].id, lowercase). The app
 *  resolves its current city against these ids case-insensitively and falls
 *  back to its own derived pick when a city has no entry (or the chosen
 *  listing is no longer published). ⚠ shared contract — see SYNC-STATUS. */
export interface FeaturedConfig {
  /** What shows right now, one per area. Kept in step with `picks`. */
  byCity: Record<string, { experienceId: string }>
  /** Every booked spot per area, in order; the first one whose dates include
   *  today shows (Dec 28 #88). */
  picks?: Record<string, { experienceId: string; from: string | null; until: string | null }[]>
  updatedAt?: TS
  updatedByEmail?: string
}
export interface PolicyTier {
  cancelDeadlineHours: number
  fullRefundBeforeDeadline: boolean
  partialRefundPct: number
  noShowPolicy: string
  reschedulingRules: string
  feesRefundable: boolean
}
export interface PoliciesConfig {
  tiers: Record<CancellationTier, PolicyTier>
  version: string
  /** The refund matrix, stated once for both clients. */
  refundRules?: { outsideWindow: 'full'; insideWindow: 'none'; noShow: 'none'; businessCancelsPaid: 'full' }
}

// ══════════════════════════════════════════════════════════════════════════
// migrationArchive/{uid} — admin-only; clients denied. The migration safety net.
// ══════════════════════════════════════════════════════════════════════════
export interface MigrationArchive {
  migratedAt: TS
  sourcePartner: Record<string, unknown>
  sourceListings: Record<string, unknown>[]
  unmappedFields: Record<string, unknown>
}

// ══════════════════════════════════════════════════════════════════════════
// v3.3 — RESERVATIONS & MONEY  (CANONICAL CONTRACT — Samson's app conforms)
//
// bookings/{id} is written by the customer app at checkout and READ by the
// dashboard. It is fully SNAPSHOTTED: the terms shown to a partner (and used to
// compute what they're owed) are frozen at booking time, immune to later edits
// of the experience, its price, or the company's commission rate. ledger/{id}
// and payouts/{id} are DERIVED from bookings — a partner never writes any of
// these; the dashboard renders them read-only.
// ══════════════════════════════════════════════════════════════════════════

/** A single option the guest picked, snapshotted (name+price frozen). */
export interface BookingSelection {
  optionId: string
  groupId: string
  name: string
  price: number        // per-unit, at booking time
  quantity: number
}

/** Processor receipt on a booking (`payment`, `copayPayments[uid]`), written
 *  by the app's Cloud Functions only. Four rails as of app release 1.55
 *  (2026-10-25): Stripe Checkout (card), Stripe PaymentIntent (Apple Pay /
 *  Google Pay one-tap), pawaPay mobile money (Wave / Orange Money, XOF),
 *  and legacy PayDunya. Booking money fields (`bookingTotal` etc.) stay in
 *  XOF regardless of the charge currency; the receipt records the charge.
 *  Refunds: Stripe refunds settle synchronously; pawaPay refunds are async
 *  (`refundState` 'processing' → 'refunded', or 'manual_review' when pawaPay
 *  rejected the refund and someone must refund by hand). */
export type PaymentReceiptStatus = 'pending' | 'completed' | 'failed' | 'cancelled' | 'refunded'
export type RefundState = 'none' | 'processing' | 'refunded' | 'manual_review'
export type PaymentReceipt = (
  | { provider: 'stripe'; sessionId: string; method?: undefined; currency: string; amountMinor: number }
  | { provider: 'stripe'; method: 'apple_pay' | 'google_pay'; paymentIntentId: string; currency: string; amountMinor: number }
  | { provider: 'pawapay'; checkoutId: string; currency: 'XOF'; amountXof: number
      mmProvider: 'WAVE_SEN' | 'ORANGE_SEN' | 'FREE_SEN'; depositId?: string; providerTransactionId?: string; failureCode?: string }
  | { provider: 'paydunya'; amountXof: number; token?: string | null }
) & {
  status: PaymentReceiptStatus
  /** The mobile-money number the guest typed at checkout (E.164), which is
   *  not always their account phone (Jordan, Dec 15). Written by the
   *  payment server. Shown to Palmera's admin only. */
  payerPhone?: string | null
  payers?: number
  updatedAt?: TS
  refundedAt?: TS
  refundState?: RefundState
  pawapayRefundId?: string
  refundFailureCode?: string
  refundSettledAt?: TS
  /** Card payments: where the money is after Stripe ('bank' = Palmera's
   *  account, 'wallet' = the pawaPay wallet). Written by the payment server;
   *  absent = not recorded, and the dashboard then says nothing. */
  cardMoneyAt?: 'bank' | 'wallet' | null
  /** Written by the dashboard when an admin sent the refund by hand. It
   *  outranks a later 'manual_review', except on pawaPay, where only
   *  pawaPay's own answer counts (see refundStateOf in payments.ts). */
  refundManual?: { by: string; note: string; at: TS | Date } | null
}

export type BookingStatus =
  | 'pending'          // provider_confirmed listing, awaiting partner action
  | 'confirmed'        // accepted (or instant-confirm)
  | 'declined'         // partner declined
  | 'cancelled'        // cancelled by guest/system (see cancellationPolicy)
  | 'completed'        // experience delivered → eligible for payout
  | 'no_show'          // guest didn't show

export interface ProposedTime {
  at: TS
  note?: string
  status: 'open' | 'accepted' | 'declined'
  proposedBy: string
  proposedAt: TS
  respondedAt?: TS | null
}

/** An order placed during the event (listings with `orderAtEvent`). Written
 *  by the app's payment server once paid; the business only marks it served. */
export interface EventOrder {
  id?: string
  bookingId: string; experienceId: string; companyId: string; providerId: string
  customerId: string; customerName: string
  title?: string                     // the listing's title, frozen
  items: { optionId?: string | null; name: string; quantity: number; unitPrice: number }[]
  total: number; currency: string
  paymentStatus: 'paid' | 'unpaid'
  status: 'paid' | 'served'
  createdAt: TS
  servedAt?: TS | null; servedBy?: string | null
}

/** Who holds one ticket of a booking. `seat` is the id its QR carries. */
export interface TicketHolder {
  ticketId: string
  seat?: string | null
  optionId?: string | null; optionName?: string | null
  uid?: string | null; name?: string | null; phone?: string | null
  paidByUid?: string | null; paidByName?: string | null
  /** Goes up by one when the ticket is given to someone else: older QR codes stop working. */
  qrVersion?: number
  scannedAt?: TS | null; assignedAt?: TS | null
}
export interface Booking {
  id?: string
  // ── Anchors (immutable; drive rules + partner queries) ──
  experienceId: string
  companyId: string
  providerId: string
  // ── Guest (minimal; no sensitive PII stored dashboard-side) ──
  customerId: string          // app user uid
  customerName: string        // display only
  customerPhone?: string | null   // optional — shown in the reservation detail view
  customerEmail?: string | null   // optional
  specialRequests?: string | null // guest note at booking, optional
  paymentStatus?: 'paid' | 'unpaid' | 'refunded' | null // app-set; reservation-mode bookings are 'unpaid'
  /** Processor state (PayDunya etc.), written by the APP onto the booking doc
   * itself — never as a separate doc. Absent for mode='reservation'. */
  // Two rails by design: PayDunya (amountXof/token) or Stripe
  // (currency/amountMinor/sessionId). Booking money fields stay XOF.
  // ── Fields the APP writes that aren't part of our v3.3 contract but are
  // present in live data (observed 2026-08-16). We only ever READ these.
  /** Split payment: how many people owe a share, and how many have paid. */
  payersCount?: number
  paidCount?: number
  /** uids of the co-payers (inconsistently populated — treat as optional). */
  copayUids?: string[]
  /** Dec 22 #82: covered member uid → uid of the friend paying their share. */
  coveredBy?: Record<string, string> | null
  /** Raw checkout snapshot the app keeps (contact details, selections…). */
  checkout?: {
    payers?: number; uid?: string
    customerPhone?: string; customerEmail?: string
    nights?: number; selections?: unknown[]
    createdAt?: TS
  }
  nights?: number
  pointsAwarded?: number
  /** Processor receipt for the host's share (see PaymentReceipt). Written
   *  only by the app's Cloud Functions. Absent for mode='reservation'. */
  payment?: PaymentReceipt | null
  /** Split payment: one receipt per co-payer uid, same shapes as `payment`
   *  (app functions, 1.55). The host's own share may appear here too. */
  copayPayments?: Record<string, PaymentReceipt>
  /** Written by the web checkout only ('web'); the apps write nothing yet. */
  source?: 'web' | 'app' | null
  /** One entry per ticket bought (item 90). Not written by anyone yet: the
   *  dashboard reads it as soon as the app does. */
  ticketHolders?: TicketHolder[] | null
  guestCount: number
  // ── When ──
  scheduledFor: TS            // the reserved date/time of the experience
  /** Suggest another time (Jordan, Dec 1): the partner offers a new slot on a
   *  pending request; the member accepts (booking moves there and confirms)
   *  or declines (stays pending). Written by the dashboard and the apps. */
  proposedTime?: ProposedTime | null
  /** Eric (Dec 4) P3-5: the guest asked for a price (the listing has none). */
  priceRequest?: boolean | null
  /** Eric (Dec 4) P3-3: the guest confirmed everyone meets this minimum age. */
  ageConfirmed?: number | null
  // ── Snapshot of the listing terms at booking time ──
  title: string
  provider: string            // company display name, frozen
  mode: ExperienceMode
  priceUnit: PriceUnit
  currency: string
  confirmationType: ConfirmationType
  basePrice: number | null    // frozen base (per priceUnit)
  cancellationPolicy: CancellationPolicy   // RESOLVED tier terms, frozen
  selections: BookingSelection[]
  // ── Money (all ints, tax-inclusive, in `currency`) ──
  bookingTotal: number        // base×unit + Σ(selection.price×qty)
  commissionRate: number      // company's rate at booking time, frozen
  /** Dec 21 #75: the rate our server fixed on this booking, and where from. */
  commissionSet?: { rate: number; source: 'experience' | 'business'; at: TS } | null
  commissionAmount: number    // round(bookingTotal × commissionRate)
  payoutAmount: number        // bookingTotal − commissionAmount → owed to partner
  // ── Lifecycle ──
  status: BookingStatus
  createdAt: TS
  updatedAt: TS
  confirmedAt: TS | null
  cancelledAt: TS | null
  /** Door check-in (ticket QR scanned by the partner) — set with status
   *  'completed' (2026-08-25, additive). */
  checkedInAt?: TS | null
  /** Guest ids from scanned per-guest tickets (palmera://checkin?…&guest=). */
  checkedInGuests?: string[]
  /** A repeating booking (listings with `allowRecurring`): every date is its
   *  own booking `<id>-s<n>`; all share `seriesId`. Written by the app's
   *  server. The dates follow the first booking's confirm or decline. */
  seriesId?: string | null
  seriesIndex?: number | null
  seriesCount?: number | null
  // ── Split-payment flags the APP's functions write (Part 5, 2026-11-03).
  // We read them; the dashboard only ever adds `payoutAdjustment.settled`
  // and `copayRefundManual`, and flips the two booleans when an admin has
  // dealt with the case by hand (Money › Split payments).
  /** Once everyone left in a split has paid, the money held is compared with
   *  bookingTotal. Short (a co-payer was refunded or dropped) → true; the
   *  booking keeps its status and the partner's payout is settled by hand. */
  payoutAdjustmentNeeded?: boolean
  payoutAdjustment?: {
    heldXof: number | null; bookingTotal: number; uncoveredXof: number | null
    reason: string            // 'copayer_refunded' | 'split_reduced'
    uid: string               // the payer who left
    at: number                // ms epoch
    /** Dashboard-written: how Palmera settled the partner's payout. */
    settled?: { by: string; note: string; at: TS | Date; payoutXof: number }
  }
  /** A co-payer's refund the processor rejected — Palmera refunds by hand. */
  refundNeedsReview?: boolean
  /** Per co-payer uid: 'refunded' | 'processing' | 'manual_review'. */
  copayRefunds?: Record<string, string>
  /** Dashboard-written: a co-payer refund an admin sent by hand. */
  copayRefundManual?: Record<string, { by: string; note: string; at: TS | Date }>
}

export type LedgerEntryType =
  | 'commission_earned'   // + credit to partner (a completed booking's payoutAmount)
  | 'payout'              // − debit (funds sent to partner)
  | 'refund'              // − reversal of a cancelled/refunded booking's credit
  | 'clawback'            // − commission reclaim (see BPA clawback terms)
  | 'adjustment'          // ± manual admin correction

/**
 * ledger/{id} — one immutable money event per row. Signed `amount`: positive
 * increases what Palmera owes the partner, negative decreases it. The partner's
 * balance = Σ amount over their company. Append-only; corrections are new rows.
 */
export interface LedgerEntry {
  id?: string
  companyId: string
  providerId: string
  bookingId: string | null    // null for manual adjustments
  payoutId: string | null     // set once rolled into a payout batch
  type: LedgerEntryType
  amount: number              // signed int, in `currency`
  currency: string
  description: string
  createdAt: TS
}

export type PayoutStatus = 'scheduled' | 'processing' | 'paid' | 'failed'

/** A clawed-back booking inside a payout (BPA clawback), snapshotted. */
export interface PayoutClawback {
  bookingId: string
  amount: number              // positive int withheld
  reason: string
}

/**
 * payouts/{id} — a biweekly payout batch for one company. Sums the eligible
 * ledger credits for the period, minus clawbacks. Admin/CF writes; partner reads.
 */
export interface Payout {
  id?: string
  companyId: string
  providerId: string
  periodStart: TS
  periodEnd: TS
  status: PayoutStatus
  currency: string
  grossAmount: number         // Σ eligible credits in period
  clawbacks: PayoutClawback[]
  clawbackTotal: number       // Σ clawbacks.amount
  netAmount: number           // grossAmount − clawbackTotal → actually sent
  method: string | null       // snapshot of company payout method
  ledgerEntryIds: string[]    // the credits settled by this batch
  reference: string | null    // processor transaction id, once paid
  scheduledFor: TS
  paidAt: TS | null
  createdAt: TS
  updatedAt: TS
}

// ── App-side (Samson's collections) — display-only types for /admin ──────
// snake_case matches what the app writes; the dashboard never writes these.
export interface AppProfile {
  id?: string // uid
  name?: string
  /** App-written. The app's language fields (`lang` | `language` |
   *  `app_language` | `appLanguage` | `locale`) decide a member's mail
   *  language; `notificationLang` ('fr' | 'en'), if the app ever lets a
   *  member pick one separately, overrides them. */
  lang?: string
  notificationLang?: 'fr' | 'en'
  handle?: string
  city?: string
  phone?: string
  instagram?: string
  avatar_url?: string
  points?: number
  annual_points?: number
  is_plus?: boolean
  created_at?: unknown
}

/** Loose shape for the rest of the app collections (moments, favorites,
 *  friends, points_ledger…) — read via lib/analytics normalizers. */
export interface AppDoc {
  id?: string
  user_id?: string
  created_at?: unknown
  [key: string]: unknown
}

// ── Marketplace (dashboard-owned; the iOS app never touches these) ───────
// Suppliers are wholesale businesses (alcohol first) selling to partners.
// Vocabulary rule: "supplier", never "vendor" — vendor blurs with
// partner/provider. Doc id is auto-generated; `uid` stays null until the
// supplier first signs in with the invited email and claims the record
// (concierge onboarding: admins author suppliers + products first).
export type SupplierStatus = 'active' | 'paused'

export interface Supplier {
  id?: string
  uid: string | null          // auth uid once claimed; null = invited only
  name: string
  email: string               // claim key — must match the auth account
  phone: string
  city: string
  status: SupplierStatus
  commissionRate: number      // decimal, e.g. 0.118 — same mechanics as companies
  notes?: string              // admin-only context (who vetted them, terms)
  /** Dépôt-vente v4 (2026-10-25). Flat delivery fee in XOF per order,
   *  charged at settlement, NO commission on it (it is the supplier's cost). */
  deliveryFee?: number
  /** Credibility thresholds on the BUSINESS ("the opposite way" — Jordan):
   *  an order with more units than `maxPerOrder`, or a first order from a
   *  business with more than `firstOrderMax`, lands in `pending_review`
   *  instead of being accepted straight away. Units = Σ qty across lines. */
  maxPerOrder?: number        // default 10
  firstOrderMax?: number      // default 10
  createdAt?: TS
  updatedAt?: TS
}

export type SupplyProductStatus = 'live' | 'hidden'

export interface SupplyProduct {
  id?: string
  supplierId: string
  supplierName: string        // denormalized for the store grid
  city: string                // denormalized from the supplier for filtering
  name: string
  category: string            // 'alcohol' first; enum grows via config/marketplace
  photo: string | null
  unit: string                // 'bottle' | 'case' | 'crate' | 'unit'…
  unitSize: string            // "75cl", "×24"…
  price: number               // XOF per unit
  stock: number               // on-platform inventory: −qty on accept, +returned on settle
  lowStockAt?: number | null  // supplier flag threshold (inventory view warns at/below)
  status: SupplyProductStatus
  createdAt?: TS
  updatedAt?: TS
}

// ── supply_orders — dépôt-vente (lend first, pay after). v4, 2026-10-25. ──
// A supplier lends stock to a business; the business uses some and returns
// the rest; the supplier verifies the returned count and ONLY THEN is the
// business charged, for what it consumed. Every transition goes through
// /api/marketplace/orders/{id} (Admin SDK): clients only READ these docs.
//
//   submitted ──accept──▶ accepted ──hand_over──▶ handed_over ──report──▶ reported
//   pending_review ─┘ (over a threshold; supplier reviews)        └──────────┐
//   reported | handed_over ──settle (supplier verifies counts)──▶ settled ───┼─▶ paid
//   settled ──charge fails / no card──▶ payment_due ──pay_now | record_payment┘
//   submitted | pending_review | accepted ──▶ declined (supplier) | cancelled (business)
//   paid ──refund (admin, Stripe)──▶ refunded
// Legacy v2 values ('awaiting_payment', 'delivered') remain only on old docs.
export type SupplyOrderStatus =
  | 'submitted' | 'pending_review' | 'accepted' | 'handed_over' | 'reported'
  | 'settled' | 'payment_due' | 'paid'
  | 'declined' | 'cancelled' | 'refunded'
  | 'awaiting_payment' | 'delivered'

export type SupplyLineMode = 'buy' | 'borrow'
export type SupplyFulfilment = 'delivery' | 'pickup'

export interface SupplyOrderItem {
  productId: string
  name: string
  unit: string
  unitSize: string
  unitPrice: number
  qty: number                 // handed over (the lend)
  mode: SupplyLineMode        // buy = charged for qty regardless; borrow = charged for qty − returned
  lineTotal: number           // full lend value: unitPrice × qty (what checkout shows)
  reportedReturnedQty: number | null   // business's leftover report (borrow lines)
  returnedQty: number | null           // supplier-VERIFIED returned count — the one that bills
  usedQty: number | null               // qty − returnedQty (buy lines: qty)
  finalLineTotal: number | null        // unitPrice × usedQty, fixed at settlement
}

export interface SupplyOrderPayment {
  provider: 'stripe'
  /** Stripe Customer of the buying company (also kept in companies/{id}/private/billing). */
  customerId: string | null
  /** Card on file at submission time; null = the business still has to save one. */
  paymentMethodId: string | null
  cardLabel: string | null             // "visa •••• 4242" for both portals
  setupSessionId: string | null        // Checkout (mode=setup) used to save the card
  paymentIntentId: string | null       // off-session charge at settlement
  checkoutSessionId: string | null     // "Pay now" fallback (mode=payment)
  status: 'none' | 'card_saved' | 'pending' | 'completed' | 'failed' | 'refunded'
  failureReason: string | null
}

export interface SupplyOrder {
  id?: string
  partnerId: string           // buyer's auth uid
  companyId: string           // buying business
  companyName: string
  supplierId: string
  supplierName: string
  items: SupplyOrderItem[]
  fulfilment: SupplyFulfilment
  deliveryFee: number         // frozen from the supplier at submission; 0 for pickup
  /** Full lend value Σ lineTotal (+ deliveryFee shown separately). Kept as
   *  `orderTotal` so v2 readers keep working. */
  orderTotal: number
  totalUnits: number          // Σ qty — what the thresholds compare against
  reviewReason: string | null // why it landed in pending_review, for the supplier
  commissionRate: number      // frozen from the supplier at submission
  /** Projection on the lend value (v2 name kept); the billed split is below. */
  commissionAmount: number
  supplierNet: number
  /** Settlement — written once by `settle`, never recomputed. */
  finalGoods: number | null           // Σ finalLineTotal
  finalTotal: number | null           // finalGoods + deliveryFee — what is charged
  finalCommissionAmount: number | null // rate × finalGoods (never on the fee)
  finalSupplierNet: number | null      // finalTotal − finalCommissionAmount
  paymentMethod: 'card' | 'off_platform' | null
  offPlatform: { method: 'cash' | 'wave' | 'orange_money' | 'other'; note: string; recordedBy: string } | null
  status: SupplyOrderStatus
  note: string                // business → supplier at order time
  declineReason: string | null
  payment: SupplyOrderPayment | null
  createdAt?: TS
  updatedAt?: TS
  submittedAt?: TS | null
  acceptedAt?: TS | null
  handedOverAt?: TS | null
  reportedAt?: TS | null
  settledAt?: TS | null
  paidAt?: TS | null
  // v2 leftovers on old docs
  deliveredAt?: TS | null
}

/** companies/{companyId}/private/billing — the business's card on file for
 *  dépôt-vente. Server-written (Admin SDK) from Stripe; owner + admin read. */
export interface CompanyBilling {
  stripeCustomerId: string
  paymentMethodId: string | null
  cardLabel: string | null    // "visa •••• 4242"
  updatedAt: TS
}

/** supplier_ledger — server-written. One credit per paid order (card: the
 *  net Palmera owes the supplier; off-platform: a negative line = the
 *  commission the supplier owes Palmera). Settled through payouts later. */
export interface SupplierLedgerEntry {
  id?: string
  supplierId: string
  supplierUid: string | null
  orderId: string
  companyName: string
  kind: 'order_net' | 'commission_owed'
  amount: number              // XOF; negative = owed to Palmera
  currency: 'XOF'
  createdAt: TS
}

// ── Team (staff) — shared with the app since 2026-12-13 ────────────────────
// The owner or a team Admin invites people with a ROLE. Admin: everything
// except payouts. Manager: reservations and listings, no money. Door: the
// check-in scanner. uid stays null until the invited person accepts.
export interface CompanyLocation { id: string; name: string; address: string; mapsLink: string | null; lat: number | null; lng: number | null }

/** Team roles. The OWNER is not a staff doc: it is companies.providerId. */
export type StaffRole = 'admin' | 'manager' | 'door' | 'bartender' | 'waiter'
/** Roles that only get the scanner (palmeraexp.com/door). */
export const SCAN_ONLY_ROLES: readonly string[] = ['door', 'bartender', 'waiter']
/** A person's role in one business, owner included. */
export type TeamRole = 'owner' | StaffRole

export interface StaffMember {
  id?: string
  companyId: string
  providerId: string          // the owning partner
  uid: string | null          // auth uid once the invite is accepted
  email: string               // dashboard invite: the address they sign in with ('' for app invites)
  phone?: string | null       // app invite: E.164 phone the member signs in with
  username?: string | null    // app invite: the handle typed, for display
  inviteUid?: string | null   // app invite: the uid that handle resolves to
  invitedBy?: string | null   // uid of who sent the invite
  name: string                // display, set by whoever invites
  role: StaffRole
  status: 'active' | 'revoked' | 'declined'
  createdAt?: TS
  updatedAt?: TS
}
