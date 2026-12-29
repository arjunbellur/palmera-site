// Paying on the web without an account (Jordan, Dec 21 #65 and Dec 23 #87):
// what a guest owes and who they are. One set of rules for a business's pay
// link and for an event page. Pure, no database: the page shows these numbers
// and the server charges them (./web-pay-server.ts).
type Doc = Record<string, unknown>
export class WebPayError extends Error { constructor(message: string, public status = 400, public fr = message) { super(message) } }

export interface Buyer { firstName: string; lastName: string; email: string; phone: string; /** Said yes to news and offers from Palmera. Never assumed. */ newsOk: boolean }
export interface CartItem { optionId: string; quantity: number }
export interface PricedLine { optionId: string; groupId: string; name: string; price: number; quantity: number }
/** What the page needs to draw a group of options. */
export interface WebGroup { id: string; name: string; kind?: string | null; required: boolean; single: boolean; max: number; options: { id: string; name: string; description: string; price: number; max: number; soldOut: boolean; color: string | null }[] }

// The franc is pegged to the euro. The app charges cards in dollars at this
// same rate, so a guest pays the same on the web and in the app.
const XOF_PER_USD = Math.round(655.957 / 1.08)
export const usdMinor = (xof: number) => Math.round((xof / XOF_PER_USD) * 100)
/** Card processors refuse less than 50 US cents. */
export const MIN_XOF = Math.ceil(0.5 * XOF_PER_USD)

const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
export function cleanBuyer(v: unknown): Buyer {
  const b = (v ?? {}) as Doc
  const firstName = clean(b.firstName, 40), lastName = clean(b.lastName, 60), email = clean(b.email, 120).toLowerCase()
  let phone = String(b.phone ?? '').replace(/[^\d+]/g, '').replace(/^00/, '+')
  // A Senegal mobile typed without its country code.
  if (/^7\d{8}$/.test(phone)) phone = `+221${phone}`
  else if (/^2217\d{8}$/.test(phone)) phone = `+${phone}`
  if (!firstName || !lastName) throw new WebPayError('Enter your first and last name.', 400, 'Indiquez votre prénom et votre nom.')
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new WebPayError('Enter your phone number with its country code, for example +221 77 000 00 00.', 400, 'Indiquez votre numéro avec l’indicatif du pays, par exemple +221 77 000 00 00.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new WebPayError('That email is not valid.', 400, 'Cette adresse e-mail n’est pas valide.')
  return { firstName, lastName, email, phone, newsOk: b.newsOk === true }
}

export type PayMethod = 'card' | 'wave' | 'orange'
/** Mobile money is approved on a Senegal phone; a card can be from anywhere. */
export function cleanMethod(v: unknown, phone: string): PayMethod {
  if (v !== 'wave' && v !== 'orange') return 'card'
  if (!/^\+2217\d{8}$/.test(phone)) throw new WebPayError('Wave and Orange Money need a Senegal mobile number.', 400, 'Wave et Orange Money demandent un numéro mobile sénégalais.')
  return v
}

const ms = (v: unknown): number | null => { const t = v as { toMillis?: () => number } | null; return typeof t?.toMillis === 'function' ? t.toMillis() : v instanceof Date ? v.getTime() : typeof v === 'string' && v ? (Number.isNaN(Date.parse(v)) ? null : Date.parse(v)) : null }
const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0))
/** `null` = not on the website at all; else whether it is sold out right now. */
function optionState(o: Doc, now: number): 'on' | 'soldOut' | null {
  const until = ms(o.availableUntil), so = ms(o.soldOutAt)
  // Sold as an add-on, or needing something only the app can check: app only.
  if (o.soldOnWebsite === false || o.addOnOnly || o.guestsMustBeMembers === true || o.withPayingAdult === true || o.requiresTable === true || (Array.isArray(o.tableNumbers) && o.tableNumbers.length)) return null
  if (until !== null && until <= now) return null
  if (o.soldOut === true || (so !== null && so <= now)) return 'soldOut'
  return o.active === false || o.salesPaused === true ? null : 'on'
}
/** The base price a booking always carries, whatever is picked. */
export const basePrice = (e: Doc) => (e.mode === 'reservation' ? 0 : num(e.price))
/** A base charged once and a required single choice: show each choice at its full price. */
export const basePerChoice = (e: Doc) => (e.priceUnit === 'per_person' ? 0 : basePrice(e))

export function webGroups(e: Doc, options: { id: string; o: Doc }[], sold: Record<string, number>, now: number): WebGroup[] {
  const groups = (Array.isArray(e.optionGroups) ? e.optionGroups : []) as Doc[]
  // A required choice kept entirely in the app: nothing can be bought here,
  // rather than selling the extras without it.
  const must = (g: Doc) => g.required === true || num(g.minSelect) > 0
  if (groups.some((g) => { const own = options.filter(({ o }) => o.groupId === g.id); return must(g) && own.some(({ o }) => o.soldOnWebsite === false) && !own.some(({ o }) => optionState(o, now)) })) return []
  return [...groups].sort((a, b) => num(a.sortOrder) - num(b.sortOrder)).map((g) => {
    const max = num(g.maxSelect) || 99
    return { id: String(g.id), name: String(g.name || ''), kind: typeof g.kind === 'string' ? g.kind : null, required: must(g), single: max === 1, max,
      options: options.filter(({ o }) => o.groupId === g.id).flatMap(({ id, o }) => {
        const st = optionState(o, now); if (!st) return []
        const left = typeof o.stockPerNight === 'number' ? Math.max(0, o.stockPerNight - num(o.soldOutside) - (sold[id] || 0)) : 99
        return [{ id, name: String(o.name || ''), description: String(o.description || ''), price: num(o.price), max: Math.min(num(o.maxQuantityPerBooking) || 1, left, 50), soldOut: st === 'soldOut' || left === 0, color: typeof o.color === 'string' ? o.color : null }]
      }).sort((a, b) => a.price - b.price) }
  }).filter((g) => g.options.length > 0)
}

/** What is already picked when the page opens (Dec 28 #94): one of the
 *  cheapest ticket on sale. The required choice first, then tickets, then
 *  tables, never a bottle or an extra on its own. */
export function cheapestPick(groups: WebGroup[], base: number): Record<string, number> {
  const rank = (g: WebGroup) => (g.required ? 0 : g.kind === 'tickets' ? 1 : g.kind === 'tables' ? 2 : 3)
  for (const g of groups.filter((x) => rank(x) < 3).sort((a, b) => rank(a) - rank(b))) {
    const o = g.options.filter((x) => !x.soldOut && x.max > 0 && x.price + base > 0).sort((a, b) => a.price - b.price)[0]
    if (o) return { [o.id]: 1 }
  }
  return {}
}

/** The price of a cart, checked against what is on sale right now. */
export function priceCart(e: Doc, options: { id: string; o: Doc }[], items: unknown, sold: Record<string, number>, now: number): { total: number; guests: number; lines: PricedLine[] } {
  const groups = webGroups(e, options, sold, now)
  const want = new Map<string, number>()
  for (const i of (Array.isArray(items) ? items : []).slice(0, 40) as Doc[]) { const q = Math.floor(Number(i?.quantity)); if (q > 0) want.set(String(i.optionId), (want.get(String(i.optionId)) || 0) + q) }
  const lines: PricedLine[] = []
  let people = 0
  for (const g of groups) {
    let inGroup = 0
    for (const o of g.options) {
      const q = want.get(o.id); if (!q) continue
      want.delete(o.id); inGroup += q
      if (o.soldOut) throw new WebPayError(`“${o.name}” is sold out.`, 409, `« ${o.name} » est épuisé.`)
      if (q > o.max) throw new WebPayError(`At most ${o.max} of “${o.name}”.`, 409, `${o.max} au maximum pour « ${o.name} ».`)
      lines.push({ optionId: o.id, groupId: g.id, name: o.name, price: o.price, quantity: q })
      people += q * Math.max(1, num(options.find((x) => x.id === o.id)?.o.peopleIncluded))
    }
    if (inGroup > g.max) throw new WebPayError(`Choose at most ${g.max} in “${g.name}”.`, 400, `${g.max} choix au maximum dans « ${g.name} ».`)
    if (g.required && inGroup === 0) throw new WebPayError(`Choose one in “${g.name}”.`, 400, `Faites un choix dans « ${g.name} ».`)
  }
  if (want.size) throw new WebPayError('One of your choices is no longer on sale. Refresh the page.', 409, 'Un de vos choix n’est plus en vente. Actualisez la page.')
  if (!lines.length) throw new WebPayError('Choose a ticket or a table.', 400, 'Choisissez un billet ou une table.')
  const max = num(e.maxGuests), guests = Math.max(1, max ? Math.min(people, max) : people)
  if (e.priceUnit === 'per_person' && max && people > max) throw new WebPayError(`At most ${max} people.`, 400, `${max} personnes au maximum.`)
  const total = basePrice(e) * (e.priceUnit === 'per_person' ? guests : 1) + lines.reduce((s, l) => s + l.price * l.quantity, 0)
  return { total, guests, lines }
}

/** What each person on a bill pays by their own link: the lines given to
 *  them, and an equal part of the lines given to nobody, to the last franc.
 *  Null when one person pays the whole bill. */
export interface BillShare { payerId: string; name: string; amount: number; lines: { name: string; price: number; quantity: number }[] }
export function billShares(d: Doc): BillShare[] | null {
  const payers = (Array.isArray(d.payers) ? d.payers : []) as Doc[], lines = (Array.isArray(d.lines) ? d.lines : []) as Doc[]
  if (payers.length < 2) return null
  const out: BillShare[] = payers.map((p) => ({ payerId: String(p.id), name: String(p.name || ''), amount: 0, lines: [] }))
  const give = (s: BillShare, name: string, price: number, quantity: number) => { if (price * quantity > 0) { s.lines.push({ name, price, quantity }); s.amount += price * quantity } }
  let extra = 0 // whoever is next in turn takes the odd franc
  for (const l of lines) {
    const price = num(l.unitPrice), qty = Math.max(1, num(l.qty)), name = String(l.description || ''), who = l.payerId ? out.find((s) => s.payerId === l.payerId) : null
    if (who) { give(who, name, price, qty); continue }
    const whole = price * qty, part = Math.floor(whole / out.length), odd = whole - part * out.length
    out.forEach((s, i) => give(s, `${qty > 1 ? `${qty} × ` : ''}${name} (1/${out.length})`, part + ((i - extra + out.length) % out.length < odd ? 1 : 0), 1))
    extra = (extra + odd) % out.length
  }
  return out.filter((s) => s.amount > 0)
}

/** Free cancellation, in the words the guest agrees to. */
export function refundTerms(tier: string | null | undefined, fr: boolean): string {
  const h = ({ flexible: 24, moderate: 48, strict: 72, firm: 120, week: 168, two_weeks: 336, month: 720 } as Record<string, number>)[String(tier)]
  if (!h) return fr ? 'Non remboursable' : 'Non-refundable'
  const d = h / 24
  return fr ? `Annulation gratuite jusqu’à ${h <= 48 ? `${h} h` : `${d} jours`} avant` : `Free cancellation until ${h <= 48 ? `${h} hours` : `${d} days`} before`
}
