// Handpicked for You: a paid placement. One listing per city and category,
// optionally between two dates. Stored in config/handpicked, the same idea
// as config/featured. Every change is logged (admin_actions), which is the
// record to bill a placement from. Server only.
//
//   config/handpicked.byCity[<market id> | 'all'][<main category id>] =
//     { experienceId, from: 'YYYY-MM-DD' | null, until: 'YYYY-MM-DD' | null }
//   'all' = all of Senegal: what a member sees with no city chosen.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { MAIN_CATEGORY_IDS, type MainCategoryId } from '@/lib/categories'

export class CurationError extends Error {}
export const ALL_AREA = 'all'
export interface HandpickedSlot { experienceId: string; from: string | null; until: string | null }
export type HandpickedByCity = Record<string, Partial<Record<MainCategoryId, HandpickedSlot>>>
const DAY = /^\d{4}-\d{2}-\d{2}$/

export async function enabledAreas(): Promise<{ id: string; name: string }[]> {
  const snap = await adminDb().collection('config').doc('markets').get()
  const cities = ((snap.data()?.cities ?? []) as { id: string; name?: string; enabled?: boolean }[]).filter((c) => c.enabled).map((c) => ({ id: String(c.id).toLowerCase(), name: String(c.name || c.id) }))
  return [{ id: ALL_AREA, name: 'All of Senegal' }, ...cities]
}

export async function getHandpicked(): Promise<HandpickedByCity> {
  const snap = await adminDb().collection('config').doc('handpicked').get()
  return (snap.data()?.byCity ?? {}) as HandpickedByCity
}

export async function setHandpicked(args: { city: string; category: string; experienceId: string | null; from?: string | null; until?: string | null; by: string }) {
  const db = adminDb()
  const city = String(args.city || '').toLowerCase()
  const areas = await enabledAreas()
  if (!areas.some((a) => a.id === city)) throw new CurationError(`"${city}" is not an area: ${areas.map((a) => a.id).join(', ')}`)
  if (!(MAIN_CATEGORY_IDS as readonly string[]).includes(args.category)) throw new CurationError(`category must be one of: ${MAIN_CATEGORY_IDS.join(', ')}`)
  const ref = db.collection('config').doc('handpicked')
  if (!args.experienceId) {
    await ref.set({ byCity: { [city]: { [args.category]: FieldValue.delete() } }, updatedAt: FieldValue.serverTimestamp(), updatedBy: args.by }, { merge: true })
    await db.collection('admin_actions').add({ kind: 'handpicked_cleared', city, category: args.category, by: args.by, at: new Date() })
    return { city, category: args.category, slot: null }
  }
  const from = args.from || null, until = args.until || null
  for (const [k, v] of [['from', from], ['until', until]] as const) if (v && (!DAY.test(v) || Number.isNaN(Date.parse(v)))) throw new CurationError(`${k} must be a date, YYYY-MM-DD`)
  if (from && until && until < from) throw new CurationError('until is before from')
  const snap = await db.collection('experiences').doc(args.experienceId).get()
  const e = snap.data()
  if (!snap.exists || !e) throw new CurationError('that listing does not exist')
  if (e.status !== 'published') throw new CurationError(`"${e.title}" is ${e.status}; only a published listing can be handpicked`)
  if (city !== ALL_AREA && String(e.city || '').toLowerCase() !== city) throw new CurationError(`"${e.title}" is in ${e.city}, not ${city}`)
  if (e.mainCategory && e.mainCategory !== args.category) throw new CurationError(`"${e.title}" is filed under ${e.mainCategory}, not ${args.category}`)
  const slot: HandpickedSlot = { experienceId: args.experienceId, from, until }
  await ref.set({ byCity: { [city]: { [args.category]: slot } }, updatedAt: FieldValue.serverTimestamp(), updatedBy: args.by }, { merge: true })
  await db.collection('admin_actions').add({ kind: 'handpicked_set', city, category: args.category, experienceId: args.experienceId, companyId: e.companyId ?? null, title: e.title ?? '', from, until, by: args.by, at: new Date() })
  return { city, category: args.category, slot, title: String(e.title || '') }
}
