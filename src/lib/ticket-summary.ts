// What a scanned ticket bought, for the door (Jordan, Dec 15 Part 2): the
// ticket type, the add-ons, whether it is paid, and how many of the party
// are already in. Pure: the same reading on the Door screen, the partner's
// scanner and in tests.
import type { Booking, BookingSelection, EventOrder, Option, OptionGroup } from './schema'

export type TicketKind = 'table' | 'ticket' | 'entry' | 'reservation'
export type TicketTag = 'table' | 'entry' | 'drinks'
export interface TicketLine { name: string; quantity: number; price: number }
export interface TicketSummary {
  kind: TicketKind
  /** "Table for 6 (2 bottles)", "VIP ×2"; '' for entry only / a plain reservation. */
  typeLabel: string
  addOns: TicketLine[]
  /** Paid extras bought during the event (event_orders). */
  ordered: (TicketLine & { served: boolean })[]
  paid: 'paid' | 'free' | 'unpaid' | 'part' | 'refunded' | 'venue'
  paidShares: { paid: number; of: number } | null
  groupSize: number
  checkedIn: number
  tags: TicketTag[]
  /** Wristbands to hand out (Dec 19 #48): one per option picked that has a colour. */
  wristbands: { colour: string; quantity: number; name: string }[]
}

const DRINKS = /unlimited|illimit|open\s*bar|all you can drink|à volonté/i
const TABLE = /\btable\b/i
const line = (s: BookingSelection): TicketLine => ({ name: String(s.name || '').trim(), quantity: Math.max(1, Number(s.quantity) || 1), price: Number(s.price) || 0 })
export const lineText = (l: TicketLine) => (l.quantity > 1 ? `${l.name} ×${l.quantity}` : l.name)

/** A live booking of a table whose guest picks the bottles, with none picked
 *  yet (item 66). The app writes each pick as "Bottle 1: ..." under its own
 *  `vip-bottles` set; the business's fixed bottles say "Bottles: ...". */
export function bottlesToPick(b: Pick<Booking, 'status' | 'selections'>, options: Option[]): boolean {
  if (b.status !== 'pending' && b.status !== 'confirmed') return false
  const picks = (Array.isArray(b.selections) ? b.selections : []).filter(Boolean)
  const guestPicks = new Set(options.filter((o) => o.bottleMode === 'guest_picks').map((o) => o.id))
  return picks.some((s) => guestPicks.has(s.optionId)) && !picks.some((s) => s.groupId === 'vip-bottles' && /^bottle\s*\d/i.test(String(s.name || '').trim()))
}

/** `groups` = the listing's optionGroups (says which set is tables or
 *  tickets). Without them, a pick whose name says "table" is a table and the
 *  rest are add-ons. `isEvent` picks the wording when nothing was chosen:
 *  "Entry only" for an event, a plain reservation otherwise. */
export function ticketSummary(b: Booking, opts: { groups?: OptionGroup[] | null; isEvent?: boolean; orders?: EventOrder[]; options?: Option[] | null } = {}): TicketSummary {
  const kindOf = new Map((opts.groups ?? []).map((g) => [g.id, g.kind ?? null]))
  const picks = (Array.isArray(b.selections) ? b.selections : []).filter((s) => s && String(s.name || '').trim())
  const tables: TicketLine[] = [], tickets: TicketLine[] = [], addOns: TicketLine[] = []
  for (const s of picks) {
    const k = kindOf.get(s.groupId)
    if (k === 'tables' || (k === undefined && TABLE.test(s.name))) tables.push(line(s))
    else if (k === 'tickets') tickets.push(line(s))
    else addOns.push(line(s))
  }
  const kind: TicketKind = tables.length ? 'table' : tickets.length ? 'ticket' : opts.isEvent ? 'entry' : 'reservation'
  const typeLabel = (tables.length ? tables : tickets).map(lineText).join(', ')
  const ordered = (opts.orders ?? []).filter((o) => o.bookingId === b.id && o.paymentStatus === 'paid')
    .flatMap((o) => (o.items || []).map((i) => ({ name: i.name, quantity: Math.max(1, Number(i.quantity) || 1), price: Number(i.unitPrice) || 0, served: o.status === 'served' })))

  const p = b.payment
  const shares = (b.payersCount ?? 0) > 1 ? { paid: Math.min(b.paidCount ?? 0, b.payersCount!), of: b.payersCount! } : null
  const paid: TicketSummary['paid'] =
    p?.status === 'refunded' || p?.refundState === 'refunded' ? 'refunded'
    : !(b.bookingTotal > 0) ? 'free'
    : shares && shares.paid < shares.of ? (shares.paid > 0 ? 'part' : 'unpaid')
    : p?.status === 'completed' ? 'paid'
    : p ? 'unpaid'
    : b.mode === 'reservation' ? 'venue' : 'unpaid'

  const groupSize = Math.max(1, Number(b.guestCount) || 1)
  const seen = Math.max((b.checkedInGuests || []).length, Number((b as { checkedInCount?: number }).checkedInCount) || 0)
  // A code for the whole party (no per-guest id) checks everyone in at once.
  const checkedIn = Math.min(groupSize, b.status === 'completed' && seen === 0 ? groupSize : seen)
  const tags: TicketTag[] = [kind === 'table' ? 'table' : 'entry']
  if ([...addOns, ...ordered].some((l) => DRINKS.test(l.name))) tags.push('drinks')
  // The colour set on each option picked; matched by id, else by name.
  const byId = new Map((opts.options ?? []).map((o) => [o.id, o])), byName = new Map((opts.options ?? []).map((o) => [o.name.trim().toLowerCase(), o]))
  const wristbands = picks.flatMap((s) => {
    const o = byId.get(s.optionId) ?? byName.get(String(s.name).trim().toLowerCase())
    return o?.wristband ? [{ colour: o.wristband, quantity: Math.max(1, Number(s.quantity) || 1), name: o.name }] : []
  })
  return { kind, typeLabel, addOns, ordered, paid, paidShares: shares, groupSize, checkedIn, tags, wristbands }
}
