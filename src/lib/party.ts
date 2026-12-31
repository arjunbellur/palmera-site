// Everyone in a reservation (Jordan, Dec 24 to 28 list: 93, and 90 when the
// app writes it): name, ticket, paid or not, scanned or not. Pure.
//
// Only what the records say. A place nobody has claimed is "Guest N", with
// the N of the app's own unnamed tickets (QR id `guest-N`). When a scan
// cannot be tied to a person, that person's `scanned` is null, not false.
import type { Booking, OptionGroup, PaymentReceipt, TicketHolder } from './schema'
import { refundStateOf } from './payments'
import { ticketSummary } from './ticket-summary'

export type PersonPaid = 'paid' | 'unpaid' | 'free' | 'refunded' | 'venue' | null
export interface PartyPerson {
  key: string
  name: string | null
  /** The N of "Guest N" when there is no name. */
  n: number | null
  buyer: boolean
  phone?: string
  ticket: string | null
  paid: PersonPaid
  /** Set when somebody else paid for this person. */
  paidBy: string | null
  scanned: boolean | null
}
export interface Party {
  people: PartyPerson[]
  /** The tickets bought, when they cannot be tied to people. */
  tickets: string
  /** Scans of tickets that carry no name we know. */
  otherScans: number
  /** A table whose bottles the guest has not picked yet. */
  bottlesToPick?: boolean
}
export interface PartySources {
  /** Members who accepted an invitation to this booking. */
  accepted?: string[]
  people?: Map<string, { name?: string; phone?: string }>
  groups?: OptionGroup[] | null
  /** Leave phone numbers out for the roles that never see them. */
  phones?: boolean
  /** Entry tickets bought later with "Add to my booking". The app keeps them
   *  as orders and leaves `guestCount` as it was, so they are added here. */
  extras?: ExtraTicket[]
}
export interface ExtraTicket { ticket: string; buyer: string | null; used: boolean }

export const guestLabel = (p: Pick<PartyPerson, 'name' | 'n'>, fr: boolean) => p.name || `${fr ? 'Invité' : 'Guest'} ${p.n ?? ''}`.trim()
export const paidLabel = (p: PartyPerson, fr: boolean): string => {
  if (p.paid === null) return ''
  if (p.paid === 'paid' && p.paidBy) return fr ? `Payé par ${p.paidBy}` : `Paid by ${p.paidBy}`
  return { paid: fr ? 'Payé' : 'Paid', unpaid: fr ? 'Non payé' : 'Not paid', free: fr ? 'Gratuit' : 'Free', refunded: fr ? 'Remboursé' : 'Refunded', venue: fr ? 'Sur place' : 'At the venue' }[p.paid]
}
export const scanLabel = (p: PartyPerson, fr: boolean) => (p.scanned === null ? '' : p.scanned ? (fr ? 'Scanné' : 'Scanned') : (fr ? 'Pas scanné' : 'Not scanned'))

const clean = (v: unknown) => String(v ?? '').trim()
const receiptPaid = (r: PaymentReceipt | undefined): PersonPaid =>
  !r ? null : r.status === 'refunded' || refundStateOf(r) === 'refunded' ? 'refunded' : r.status === 'completed' ? 'paid' : 'unpaid'

export function buildParty(b: Booking, src: PartySources = {}): Party {
  const names = src.people ?? new Map<string, { name?: string; phone?: string }>()
  const size = Math.max(1, Number(b.guestCount) || 1)
  const summary = ticketSummary(b, { groups: src.groups })
  const buyerUid = clean(b.customerId)
  const buyerName = clean(b.customerName) || clean(names.get(buyerUid)?.name) || null
  const nameOf = (uid: string) => (uid && uid === buyerUid ? buyerName : clean(names.get(uid)?.name) || null)
  const withPhone = (v: unknown) => (src.phones && clean(v) ? { phone: clean(v) } : {})
  const buyerPhone = b.customerPhone || b.checkout?.customerPhone || names.get(buyerUid)?.phone

  // ── tickets ──
  const kinds = new Map((src.groups ?? []).map((g) => [g.id, g.kind]))
  const picks = (Array.isArray(b.selections) ? b.selections : []).filter((s) => s && clean(s.name))
  const main = picks.filter((s) => {
    const k = kinds.get(s.groupId)
    return summary.kind === 'table' ? k === 'tables' || (k === undefined && /\btable\b/i.test(s.name)) : k === 'tickets'
  })
  const types = [...new Set(main.map((s) => clean(s.name)))]
  const shared = types.length === 1 ? types[0] : null
  const tickets = types.length > 1 ? summary.typeLabel : ''

  // ── scans: the ids the QR codes carry ──
  const raw = b as Booking & { checkedInGuests?: unknown; checkedInUids?: unknown; checkedIn?: unknown }
  const list = (v: unknown) => (Array.isArray(v) ? v.map(clean).filter(Boolean) : [])
  const scans = new Set([...list(raw.checkedInGuests), ...list(raw.checkedInUids), ...Object.keys((raw.checkedIn && typeof raw.checkedIn === 'object' ? raw.checkedIn : {}) as object)]
    .map((k) => k.replace(/^me-(?!self$)/, '')).map((k) => (buyerUid && k === buyerUid ? 'host' : k)))
  // One code for the whole party checks everyone in at once.
  const wholeIn = b.status === 'completed' && scans.size === 0
  const used = new Set<string>()
  const seen = (...keys: string[]) => { const hit = keys.filter((k) => k && scans.has(k)); hit.forEach((k) => used.add(k)); return hit.length > 0 }

  // ── the ticket holders the app writes, once it does (item 90) ──
  const holders = (Array.isArray(b.ticketHolders) ? b.ticketHolders : []).filter((h): h is TicketHolder => !!h && typeof h === 'object')
  const people: (PartyPerson & { sure: boolean })[] = []
  const settled = summary.paid === 'refunded' || summary.paid === 'free' || summary.paid === 'venue' ? summary.paid : null
  if (holders.length > 0) {
    holders.forEach((h, i) => {
      const uid = clean(h.uid), seat = clean(h.seat)
      const payer = clean(h.paidByUid)
      const name = clean(h.name) || nameOf(uid)
      const payerName = clean(h.paidByName) || nameOf(payer) || (payer ? null : buyerName)
      const own = payer ? payer === uid : payerName === name
      const all = summary.paid === 'paid'
      const receipt = payer && payer !== buyerUid ? receiptPaid(b.copayPayments?.[payer]) : null
      const paid: PersonPaid = settled ?? (all ? 'paid' : receipt ?? (receiptPaid(b.payment ?? undefined) || 'unpaid'))
      const hit = seen(clean(h.ticketId), uid && uid === buyerUid ? 'host' : uid, seat)
      people.push({
        key: clean(h.ticketId) || `t${i}`, name, n: name ? null : i + 1, buyer: !!uid && uid === buyerUid,
        ...withPhone(h.phone || (uid === buyerUid ? buyerPhone : names.get(uid)?.phone)),
        ticket: clean(h.optionName) || shared, paid, paidBy: paid === 'paid' && !own ? payerName : null,
        scanned: wholeIn || !!h.scannedAt || hit, sure: true,
      })
    })
  } else {
    const payers = Math.max(1, Number(b.payersCount) || 1), paidCount = Number(b.paidCount) || 0
    const split = payers > 1, allIn = summary.paid === 'paid'
    const copay = new Set(list(b.copayUids))
    const paidFor = (uid: string): { paid: PersonPaid; paidBy: string | null } => {
      if (settled) return { paid: settled, paidBy: null }
      const host = uid === buyerUid
      if (!split) return { paid: allIn ? 'paid' : 'unpaid', paidBy: allIn && !host ? buyerName : null }
      const own = host ? receiptPaid(b.payment ?? undefined) ?? receiptPaid(b.copayPayments?.[uid]) : receiptPaid(b.copayPayments?.[uid])
      if (own === 'refunded') return { paid: 'refunded', paidBy: null }
      if (own === 'paid' || copay.has(uid)) return { paid: 'paid', paidBy: null }
      const friend = clean(b.coveredBy?.[uid])
      if (friend && (allIn || copay.has(friend))) return { paid: 'paid', paidBy: nameOf(friend) }
      if (allIn) return { paid: 'paid', paidBy: null }
      return { paid: payers >= size || own === 'unpaid' || paidCount === 0 ? 'unpaid' : null, paidBy: null }
    }
    people.push({ key: 'host', name: buyerName, n: null, buyer: true, ...withPhone(buyerPhone), ticket: shared, ...paidFor(buyerUid), scanned: wholeIn || seen('host'), sure: true })
    const members = [...new Set([...copay, ...(src.accepted ?? [])])].filter((u) => u && u !== buyerUid && u !== 'host' && u !== 'unknown')
    for (const uid of members) {
      people.push({ key: uid, name: nameOf(uid), n: null, buyer: false, ...withPhone(names.get(uid)?.phone), ticket: shared, ...paidFor(uid), scanned: wholeIn || seen(uid), sure: false })
    }
    const open = Math.max(0, size - people.length)
    for (let i = 1; i <= open; i++) {
      const paid: PersonPaid = settled ?? (allIn ? 'paid' : !split || paidCount === 0 ? 'unpaid' : null)
      people.push({ key: `guest-${i}`, name: null, n: i, buyer: false, ticket: shared, paid, paidBy: paid === 'paid' && !split ? buyerName : null, scanned: wholeIn || seen(`guest-${i}`), sure: false })
    }
    let n = open
    for (const p of people) if (!p.name && p.n === null) p.n = ++n
  }
  const otherScans = [...scans].filter((k) => !used.has(k)).length
  const everyone = people.filter((p) => p.scanned).length + otherScans >= people.length
  let last = Math.max(0, ...people.map((p) => p.n ?? 0))
  const later: PartyPerson[] = (src.extras ?? []).map((x) => ({ key: '', name: null, n: ++last, buyer: false, ticket: x.ticket, paid: 'paid', paidBy: x.buyer || buyerName, scanned: x.used }))
  return {
    // The uid stays on the server: the browser gets a position.
    people: [...people.map(({ sure, ...p }) => ({ ...p, scanned: p.scanned || everyone ? true : otherScans > 0 && !sure ? null : false })), ...later].map((p, i) => ({ ...p, key: String(i) })),
    tickets, otherScans: everyone ? 0 : otherScans,
  }
}

/** One line per person for the spreadsheet. */
export const partyCells = (p: PartyPerson, fr: boolean) => [p.ticket ?? '', paidLabel({ ...p, paidBy: null }, fr), p.paidBy ?? '', scanLabel(p, fr)]
