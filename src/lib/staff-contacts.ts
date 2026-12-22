// A venue's staff contacts (Jordan, Dec 19 #47): name, role and WhatsApp
// number, kept at companies/{id}/private/staff_contacts { list, updatedAt,
// updatedBy }. Only the server reads or writes it (Admin SDK): phone
// numbers never sit on the public company document. Bartenders and waiters
// get a WhatsApp for every table booked or drink bought
// (alertStaffWhatsApp in src/lib/whatsapp.ts).
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { sendableWhatsApp } from '@/lib/contact'

// 'all' (Dec 21 #53): gets every booking alert the business's own contact gets.
export const STAFF_ROLES = ['all', 'bouncer', 'bartender', 'waiter'] as const
export type StaffContactRole = typeof STAFF_ROLES[number]
export interface StaffContact { name: string; role: StaffContactRole; phone: string }
export const MAX_STAFF_CONTACTS = 40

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
    return [{ name, role, phone }]
  }).slice(0, MAX_STAFF_CONTACTS)
}

/** Replace the list. Rows without a usable WhatsApp number are dropped. */
export async function setStaffContacts(companyId: string, list: unknown, by: string): Promise<StaffContact[]> {
  const next = clean(list)
  await ref(companyId).set({ list: next, updatedAt: FieldValue.serverTimestamp(), updatedBy: by })
  adminDb().collection('admin_actions').add({ kind: 'staff_contacts_set', by, companyId, count: next.length, at: new Date() }).catch(() => {})
  return next
}
