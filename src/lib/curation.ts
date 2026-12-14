// Handpicked for You: a paid placement. Palmera's own picks for an area, IN
// ORDER, several per category allowed, each optionally between two dates.
// Stored in config/handpicked, the same idea as config/featured. Every change
// is logged (admin_actions), which is the record to bill a placement from.
// Server only.
//
//   config/handpicked.picks[<market id> | 'all'] = [            (since 2026-12-13)
//     { experienceId, category, from: 'YYYY-MM-DD' | null, until: 'YYYY-MM-DD' | null }, …]
//     the order of the array is the order to show.
//   config/handpicked.byCity[<area>][<main category id>] = { experienceId, from, until }
//     the FIRST pick of each category, kept in step for app builds that
//     still read the older one-per-category shape.
//   'all' = all of Senegal: what a member sees with no city chosen.
import { FieldValue, FieldPath } from 'firebase-admin/firestore'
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

export interface HandpickedPick extends HandpickedSlot { category: MainCategoryId }
export type HandpickedPicks = Record<string, HandpickedPick[]>

export async function getHandpicked(): Promise<HandpickedByCity> {
  const snap = await adminDb().collection('config').doc('handpicked').get()
  return (snap.data()?.byCity ?? {}) as HandpickedByCity
}

/** The ordered picks of every area. An area saved before picks existed is
 *  read from its one-per-category slots, in category order. */
export async function getHandpickedPicks(): Promise<HandpickedPicks> {
  const d = (await adminDb().collection('config').doc('handpicked').get()).data() ?? {}
  const picks = (d.picks ?? {}) as HandpickedPicks
  const byCity = (d.byCity ?? {}) as HandpickedByCity
  const out: HandpickedPicks = {}
  for (const area of new Set([...Object.keys(picks), ...Object.keys(byCity)])) {
    out[area] = Array.isArray(picks[area])
      ? picks[area]
      : MAIN_CATEGORY_IDS.flatMap((c) => { const s = byCity[area]?.[c]; return s?.experienceId ? [{ ...s, category: c }] : [] })
  }
  return out
}

/** Replace an area's picks with this ordered list. */
export async function saveHandpickedPicks(args: { city: string; picks: { experienceId: string; from?: string | null; until?: string | null }[]; by: string }) {
  const db = adminDb()
  const city = String(args.city || '').toLowerCase()
  const areas = await enabledAreas()
  if (!areas.some((a) => a.id === city)) throw new CurationError(`"${city}" is not an area: ${areas.map((a) => a.id).join(', ')}`)
  if (args.picks.length > 40) throw new CurationError('at most 40 picks per area')
  const seen = new Set<string>()
  const next: (HandpickedPick & { title: string; companyId: string | null })[] = []
  for (const p of args.picks) {
    const id = String(p.experienceId || '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    const from = p.from || null, until = p.until || null
    for (const [k, v] of [['from', from], ['until', until]] as const) if (v && (!DAY.test(v) || Number.isNaN(Date.parse(v)))) throw new CurationError(`${k} must be a date, YYYY-MM-DD`)
    if (from && until && until < from) throw new CurationError('until is before from')
    const snap = await db.collection('experiences').doc(id).get()
    const e = snap.data()
    if (!snap.exists || !e) throw new CurationError('that listing does not exist')
    if (e.status !== 'published') throw new CurationError(`"${e.title}" is ${e.status}; only a published listing can be handpicked`)
    if (city !== ALL_AREA && String(e.city || '').toLowerCase() !== city) throw new CurationError(`"${e.title}" is in ${e.city}, not ${city}`)
    if (!(MAIN_CATEGORY_IDS as readonly string[]).includes(e.mainCategory)) throw new CurationError(`"${e.title}" has no category yet; set one on the listing first`)
    next.push({ experienceId: id, category: e.mainCategory as MainCategoryId, from, until, title: String(e.title || ''), companyId: e.companyId ?? null })
  }
  const before = (await getHandpickedPicks())[city] ?? []
  const stored: HandpickedPick[] = next.map(({ experienceId, category, from, until }) => ({ experienceId, category, from, until }))
  const first: Partial<Record<MainCategoryId, HandpickedSlot>> = {}
  for (const p of stored) if (!first[p.category]) first[p.category] = { experienceId: p.experienceId, from: p.from, until: p.until }
  const ref = db.collection('config').doc('handpicked')
  await ref.set({ updatedAt: FieldValue.serverTimestamp(), updatedBy: args.by }, { merge: true })
  await ref.update(new FieldPath('picks', city), stored, new FieldPath('byCity', city), first)
  // The billing record: one line per placement that started, changed dates or ended.
  const was = new Map(before.map((p) => [p.experienceId, p]))
  const log = db.collection('admin_actions')
  for (const p of next) {
    const o = was.get(p.experienceId)
    if (!o || o.from !== p.from || o.until !== p.until) await log.add({ kind: 'handpicked_set', city, category: p.category, experienceId: p.experienceId, companyId: p.companyId, title: p.title, from: p.from, until: p.until, by: args.by, at: new Date() })
  }
  for (const o of before) if (!seen.has(o.experienceId)) await log.add({ kind: 'handpicked_cleared', city, category: o.category, experienceId: o.experienceId, by: args.by, at: new Date() })
  return { city, picks: next.map(({ companyId: _c, ...p }) => p) }
}

/**
 * One listing at a time (the connector's shape). With a listing: add it to
 * the area's picks, or move it / change its dates if it is already there
 * (position is 1-based; left out = keep its place, or the end for a new
 * pick). With experienceId null: remove every pick of that category.
 */
export async function setHandpicked(args: { city: string; category?: string; experienceId: string | null; from?: string | null; until?: string | null; position?: number | null; by: string }) {
  const city = String(args.city || '').toLowerCase()
  const cur = (await getHandpickedPicks())[city] ?? []
  if (!args.experienceId) {
    if (!(MAIN_CATEGORY_IDS as readonly string[]).includes(args.category || '')) throw new CurationError(`category must be one of: ${MAIN_CATEGORY_IDS.join(', ')}`)
    await saveHandpickedPicks({ city, picks: cur.filter((p) => p.category !== args.category), by: args.by })
    return { city, category: args.category, slot: null }
  }
  const at = cur.findIndex((p) => p.experienceId === args.experienceId)
  const old = at >= 0 ? cur[at] : null
  const mine = { experienceId: args.experienceId, from: args.from === undefined ? old?.from ?? null : args.from, until: args.until === undefined ? old?.until ?? null : args.until }
  const rest: { experienceId: string; from?: string | null; until?: string | null }[] = cur.filter((p) => p.experienceId !== args.experienceId)
  const pos = args.position && args.position >= 1 ? Math.min(args.position - 1, rest.length) : at >= 0 ? Math.min(at, rest.length) : rest.length
  rest.splice(pos, 0, mine)
  const r = await saveHandpickedPicks({ city, picks: rest, by: args.by })
  const saved = r.picks.find((p) => p.experienceId === args.experienceId)!
  return { city, category: saved.category, slot: { experienceId: saved.experienceId, from: saved.from, until: saved.until } as HandpickedSlot, title: saved.title, position: r.picks.indexOf(saved) + 1 }
}

/** Take one listing out of an area's picks. */
export async function removeHandpicked(args: { city: string; experienceId: string; by: string }) {
  const city = String(args.city || '').toLowerCase()
  const cur = (await getHandpickedPicks())[city] ?? []
  if (!cur.some((p) => p.experienceId === args.experienceId)) throw new CurationError('that listing is not handpicked in this area')
  return saveHandpickedPicks({ city, picks: cur.filter((p) => p.experienceId !== args.experienceId), by: args.by })
}

// ── The order of any list (config/ordering) ─────────────────────────────────
//   config/ordering.lists[<key>] = [experienceId, …]   pinned, first = shown first
//   keys: trending:<area> · category:<area>:<main category id> · company:<companyId>
//   Listings not in the array follow in the default order (src/lib/listing-order.ts).
export async function getOrdering(): Promise<Record<string, string[]>> {
  const snap = await adminDb().collection('config').doc('ordering').get()
  return (snap.data()?.lists ?? {}) as Record<string, string[]>
}
/** Pin a list's order. An empty array clears it (back to the default order). */
export async function saveOrdering(args: { key: string; ids: string[]; by: string }) {
  const { validOrderKey, ORDER_MAX } = await import('@/lib/listing-order')
  if (!validOrderKey(args.key)) throw new CurationError('unknown list: use trending:<area>, category:<area>:<category> or company:<business id>')
  const ids = [...new Set(args.ids.map(String).filter((i) => /^[A-Za-z0-9_-]{4,128}$/.test(i)))]
  if (ids.length > ORDER_MAX) throw new CurationError(`at most ${ORDER_MAX} listings in one list`)
  const db = adminDb()
  const ref = db.collection('config').doc('ordering')
  await ref.set({ updatedAt: FieldValue.serverTimestamp(), updatedBy: args.by }, { merge: true })
  await ref.update(new FieldPath('lists', args.key), ids.length ? ids : FieldValue.delete())
  await db.collection('admin_actions').add({ kind: ids.length ? 'order_set' : 'order_cleared', list: args.key, count: ids.length, by: args.by, at: new Date() })
  return { key: args.key, ids }
}
