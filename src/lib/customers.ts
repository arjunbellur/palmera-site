// New customers (Jordan, Dec 17 Part 2 #23; La Base's must-have): everyone
// whose FIRST booking with a business falls in a period, with what the
// business already sees on that booking (name, phone, email).
import { guestKey } from '@/lib/guest-key'
import { adminDb } from '@/lib/firebase-admin'

export interface NewCustomer {  /** False: paid on the web, no account yet. */ onPalmera: boolean; /** Agreed to offers by email (asked on the web checkout). */ newsOk: boolean; uid: string; name: string; phone: string; email: string; date: string; title: string; experienceId: string; companyId: string; companyName: string; bookings: number; lang: string }
const when = (v: unknown): Date | null => {
  const d = v && typeof (v as { toDate?: () => Date }).toDate === 'function' ? (v as { toDate: () => Date }).toDate() : v instanceof Date ? v : null
  return d && !Number.isNaN(d.getTime()) ? d : null
}

/** `companyId` null = every business (Palmera admins only). Dates are YYYY-MM-DD, inclusive. */
export async function newCustomers(args: { companyId: string | null; from?: string | null; to?: string | null; experienceId?: string | null }): Promise<NewCustomer[]> {
  const col = adminDb().collection('bookings')
  const snap = await (args.companyId ? col.where('companyId', '==', args.companyId) : col)
    .select('customerId', 'customerName', 'customerPhone', 'customerEmail', 'checkout', 'status', 'createdAt', 'title', 'experienceId', 'companyId', 'provider', 'lang', 'newsOk').get()
  // First booking per person PER business.
  const first = new Map<string, NewCustomer & { at: number }>()
  for (const doc of snap.docs) {
    const b = doc.data()
    const uid = guestKey(b), at = when(b.createdAt)
    if (!uid || !at || b.status === 'declined') continue
    const key = `${b.companyId || ''}:${uid}`
    const row = first.get(key)
    const mine = { uid, onPalmera: !!b.customerId, newsOk: b.newsOk === true, name: String(b.customerName || '').trim().slice(0, 80), phone: String(b.customerPhone || b.checkout?.customerPhone || '').slice(0, 24), email: String(b.customerEmail || b.checkout?.customerEmail || '').slice(0, 120),
      date: at.toISOString(), title: String(b.title || '').slice(0, 120), experienceId: String(b.experienceId || ''), companyId: String(b.companyId || ''), companyName: String(b.provider || '').slice(0, 80), lang: b.lang === 'fr' || b.lang === 'en' ? b.lang : '', at: at.getTime() }
    if (!row) first.set(key, { ...mine, bookings: 1 })
    else if (mine.at < row.at) first.set(key, { ...mine, name: mine.name || row.name, phone: mine.phone || row.phone, email: mine.email || row.email, newsOk: mine.newsOk || row.newsOk, bookings: row.bookings + 1 })
    else { row.bookings += 1; row.newsOk ||= mine.newsOk; row.name ||= mine.name; row.phone ||= mine.phone; row.email ||= mine.email }
  }
  const from = args.from && /^\d{4}-\d{2}-\d{2}$/.test(args.from) ? Date.parse(`${args.from}T00:00:00Z`) : -Infinity
  const to = args.to && /^\d{4}-\d{2}-\d{2}$/.test(args.to) ? Date.parse(`${args.to}T23:59:59Z`) : Infinity
  return [...first.values()].filter((r) => r.at >= from && r.at <= to && (!args.experienceId || r.experienceId === args.experienceId))
    .sort((a, b) => b.at - a.at).slice(0, 5000).map(({ at, ...r }) => { void at; return r })
}
