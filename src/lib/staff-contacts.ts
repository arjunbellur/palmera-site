// The people and numbers of a business that WhatsApp messages can go to,
// kept at companies/{id}/private/staff_contacts { list, updatedAt,
// updatedBy }. Only the server reads or writes it (Admin SDK): phone
// numbers never sit on the public company document. Two kinds of row:
//   · staff (Jordan, Dec 19 #47): bouncer, bartender, waiter. Bartenders and
//     waiters get a WhatsApp for every table booked or drink bought;
//   · business numbers (role 'all'; Dec 21 #53, list item 106): a label and
//     what each receives. See src/lib/business-numbers.ts.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { alertWhatsApp, sendableWhatsApp } from '@/lib/contact'
import { alertsOf, businessNumbers, cleanAlerts, numberRows, rowsToStore, type BusinessNumber, type NumberAlerts, type NumberRow } from '@/lib/business-numbers'
import { updateCompanyProfile } from '@/lib/admin-partners'

export const STAFF_ROLES = ['all', 'bouncer', 'bartender', 'waiter'] as const
export type StaffContactRole = typeof STAFF_ROLES[number]
export interface StaffContact { name: string; role: StaffContactRole; phone: string; label?: string; alerts?: NumberAlerts }
export const MAX_STAFF_CONTACTS = 40
export const MAX_NUMBERS = 10
/** A reason the person can act on. */
export class NumbersError extends Error {}

const ref = (companyId: string) => adminDb().collection('companies').doc(companyId).collection('private').doc('staff_contacts')

export async function getStaffContacts(companyId: string): Promise<StaffContact[]> {
  const d = (await ref(companyId).get()).data()
  return clean(d?.list)
}

function clean(list: unknown): StaffContact[] {
  const seen = new Set<string>()
  return (Array.isArray(list) ? list : []).flatMap((s: Record<string, unknown>) => {
    const phone = sendableWhatsApp(s?.phone)
    const role = STAFF_ROLES.find((r) => r === s?.role)
    const name = String(s?.name || '').trim().slice(0, 60)
    if (!phone || !role || seen.has(`${role}:${phone}`)) return []
    seen.add(`${role}:${phone}`)
    const label = role === 'all' ? String(s?.label || '').trim().slice(0, 40) : '', alerts = role === 'all' ? cleanAlerts(s?.alerts) : undefined
    return [{ name, role, phone, ...(label ? { label } : {}), ...(alerts ? { alerts } : {}) }]
  }).slice(0, MAX_STAFF_CONTACTS)
}

/** Replace the list. Rows without a usable WhatsApp number are dropped.
 *  `staffOnly`: the business numbers are kept as they are. */
export async function setStaffContacts(companyId: string, list: unknown, by: string, staffOnly = false): Promise<StaffContact[]> {
  const next = await adminDb().runTransaction(async (tx) => {
    const kept = staffOnly ? clean((await tx.get(ref(companyId))).data()?.list).filter((r) => r.role === 'all') : []
    const rows = [...kept, ...clean(list).filter((r) => !staffOnly || r.role !== 'all')].slice(0, MAX_STAFF_CONTACTS)
    tx.set(ref(companyId), { list: rows, updatedAt: FieldValue.serverTimestamp(), updatedBy: by })
    return rows
  })
  adminDb().collection('admin_actions').add({ kind: 'staff_contacts_set', by, companyId, count: next.length, at: new Date() }).catch(() => {})
  return next
}

// ── Business numbers ────────────────────────────────────────────────────────
async function context(companyId: string) {
  const db = adminDb()
  const co = await db.collection('companies').doc(companyId).get()
  if (!co.exists) throw new NumbersError('That business no longer exists.')
  const company = co.data()!
  const provider = company.providerId ? (await db.collection('providers').doc(String(company.providerId)).get()).data() : undefined
  return { company, provider }
}
export async function getBusinessNumbers(companyId: string): Promise<BusinessNumber[]> {
  const [{ company, provider }, d] = await Promise.all([context(companyId), ref(companyId).get()])
  return businessNumbers(d.data()?.list, company, provider)
}

/** Save the whole set of business numbers, and which one is the Message line.
 *  Staff rows are untouched. */
export async function setBusinessNumbers(companyId: string, input: unknown, message: unknown, by: string): Promise<BusinessNumber[]> {
  const rows: NumberRow[] = []
  for (const r of (Array.isArray(input) ? input : []) as Record<string, unknown>[]) {
    const phone = sendableWhatsApp(r?.phone)
    if (!phone) throw new NumbersError('One of the numbers is not valid. Use the country code, like +221 77 123 45 67.')
    if (rows.some((x) => x.phone === phone)) throw new NumbersError('The same number is there twice.')
    rows.push(...numberRows([{ ...r, phone, role: 'all' }]))
  }
  if (rows.length > MAX_NUMBERS) throw new NumbersError(`${MAX_NUMBERS} numbers at most.`)
  const { company, provider } = await context(companyId)
  const line = sendableWhatsApp(message), was = sendableWhatsApp(company.whatsapp)
  if (message != null && message !== '' && !rows.some((r) => r.phone === line)) throw new NumbersError('The Message line must be one of the numbers.')

  const moving = !!line && line !== was
  const main = alertWhatsApp(provider, company), named = !!sendableWhatsApp(company.operations?.opsContactWhatsapp)
  const db = adminDb()
  await db.runTransaction(async (tx) => {
    const list = (await tx.get(ref(companyId))).data()?.list
    const store = rowsToStore(rows, businessNumbers(list, company, provider), numberRows(list))
    // The account holder's own number was the fallback and stops being it: keep its alerts as a number of its own.
    const keep = moving && !named && main && main !== was ? rows.find((r) => r.phone === main) : undefined
    if (keep && !store.some((r) => r.phone === main)) store.push({ ...keep, alerts: alertsOf(keep) })
    tx.set(ref(companyId), { list: [...store.map((r) => ({ ...r, role: 'all' as const })), ...clean(list).filter((r) => r.role !== 'all')].slice(0, MAX_STAFF_CONTACTS), updatedAt: FieldValue.serverTimestamp(), updatedBy: by })
  })
  if (moving) {
    // The alerts keep going where they went: moving the Message button to
    // another number must not move the booking alerts with it.
    if (was && !named) await db.collection('companies').doc(companyId).update({ 'operations.opsContactWhatsapp': was })
    // Also copies the number onto every listing, which is where the apps read it.
    await updateCompanyProfile({ companyId, patch: { whatsapp: line }, by })
  }
  db.collection('admin_actions').add({ kind: 'business_numbers_set', by, companyId, count: rows.length, at: new Date() }).catch(() => {})
  return getBusinessNumbers(companyId)
}
