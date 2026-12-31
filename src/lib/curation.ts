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
import { inApp, isTakenDown, toMs } from '@/lib/listing-window'
import { NOTE_MAX, SUGGEST_DAYS, activeOn, dakarDay, firstLive, type Dates, type NewPick } from '@/lib/placements'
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

// ── Notes ("paid 25.000 F, 2 weeks") ───────────────────────────────────────
// `config` is public, so a note never goes there. They are kept in
// `admin_settings/placements` (server only), by spot:
//   handpicked:<area>:<listing id> · featured:<area>:<listing id> · new:<business id>
type Noted = { note?: string | null }
export async function getNotes(): Promise<Record<string, string>> {
  return ((await adminDb().collection('admin_settings').doc('placements').get()).data()?.notes ?? {}) as Record<string, string>
}
/** The notes of one list. A note left out stays; one that is gone from the list goes. */
async function saveNotes(prefix: string, rows: ({ id: string } & Noted)[], by: string) {
  const old = await getNotes(), keep = new Set(rows.map((r) => prefix + r.id))
  const patch: Record<string, string | FieldValue> = {}
  for (const k of Object.keys(old)) if (k.startsWith(prefix) && !keep.has(k)) patch[k] = FieldValue.delete()
  for (const r of rows) {
    if (r.note === undefined) continue
    const v = String(r.note ?? '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX), k = prefix + r.id
    if (v !== (old[k] ?? '')) patch[k] = v || FieldValue.delete()
  }
  if (Object.keys(patch).length) await adminDb().collection('admin_settings').doc('placements').set({ notes: patch, updatedAt: FieldValue.serverTimestamp(), updatedBy: by }, { merge: true })
}
/** A list with its notes, for the admin. */
export const withNotes = <T>(prefix: string, rows: T[], id: (r: T) => string, notes: Record<string, string>) => rows.map((r) => ({ ...r, note: notes[prefix + id(r)] ?? '' }))
function dates(p: { from?: string | null; until?: string | null }): Dates {
  const from = p.from || null, until = p.until || null
  for (const [k, v] of [['from', from], ['until', until]] as const) if (v && (!DAY.test(v) || Number.isNaN(Date.parse(v)))) throw new CurationError(`${k} must be a date, YYYY-MM-DD`)
  if (from && until && until < from) throw new CurationError('until is before from')
  return { from, until }
}

/** Add one entry to a list, or change it where it is. `first`: a new one goes to the top. */
export function placeSpot<T extends object>(list: T[], mine: (x: T) => boolean, fresh: T, patch: object, position: unknown, first = false): T[] {
  const at = list.findIndex(mine), rest = list.filter((x) => !mine(x))
  const pos = typeof position === 'number' && position >= 1 ? Math.min(Math.floor(position) - 1, rest.length) : at >= 0 ? at : first ? 0 : rest.length
  rest.splice(pos, 0, { ...(at >= 0 ? list[at] : fresh), ...patch })
  return rest
}

/** Replace an area's picks with this ordered list. A pick already in it whose
 *  listing is no longer live is dropped, so a past event never blocks a save. */
export async function saveHandpickedPicks(args: { city: string; picks: ({ experienceId: string; from?: string | null; until?: string | null } & Noted)[]; by: string }) {
  const db = adminDb()
  const city = String(args.city || '').toLowerCase()
  const areas = await enabledAreas()
  if (!areas.some((a) => a.id === city)) throw new CurationError(`"${city}" is not an area: ${areas.map((a) => a.id).join(', ')}`)
  if (args.picks.length > 40) throw new CurationError('at most 40 picks per area')
  const seen = new Set<string>(), before = (await getHandpickedPicks())[city] ?? [], had = new Set(before.map((p) => p.experienceId))
  const next: (HandpickedPick & { title: string; companyId: string | null })[] = []
  for (const p of args.picks) {
    const id = String(p.experienceId || '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    const { from, until } = dates(p)
    const snap = await db.collection('experiences').doc(id).get()
    const e = snap.data()
    if (had.has(id) && (!e || e.status !== 'published' || !inApp(e))) continue
    if (!snap.exists || !e) throw new CurationError('that listing does not exist')
    if (e.status !== 'published') throw new CurationError(`"${e.title}" is ${e.status}; only a published listing can be handpicked`)
    if (!inApp(e)) throw new CurationError(`"${e.title}" is on the website only`)
    if (city !== ALL_AREA && String(e.city || '').toLowerCase() !== city) throw new CurationError(`"${e.title}" is in ${e.city}, not ${city}`)
    if (!(MAIN_CATEGORY_IDS as readonly string[]).includes(e.mainCategory)) throw new CurationError(`"${e.title}" has no category yet; set one on the listing first`)
    next.push({ experienceId: id, category: e.mainCategory as MainCategoryId, from, until, title: String(e.title || ''), companyId: e.companyId ?? null })
  }
  const stored: HandpickedPick[] = next.map(({ experienceId, category, from, until }) => ({ experienceId, category, from, until }))
  const first: Partial<Record<MainCategoryId, HandpickedSlot>> = {}
  for (const p of stored) if (!first[p.category]) first[p.category] = { experienceId: p.experienceId, from: p.from, until: p.until }
  const ref = db.collection('config').doc('handpicked')
  await ref.set({ updatedAt: FieldValue.serverTimestamp(), updatedBy: args.by }, { merge: true })
  await ref.update(new FieldPath('picks', city), stored, new FieldPath('byCity', city), first)
  await saveNotes(`handpicked:${city}:`, args.picks.filter((p) => next.some((n) => n.experienceId === p.experienceId)).map((p) => ({ id: p.experienceId, note: p.note })), args.by)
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
export async function setHandpicked(args: { city: string; category?: string; experienceId: string | null; from?: string | null; until?: string | null; note?: string | null; position?: number | null; by: string }) {
  const city = String(args.city || '').toLowerCase()
  const cur = (await getHandpickedPicks())[city] ?? []
  if (!args.experienceId) {
    if (!(MAIN_CATEGORY_IDS as readonly string[]).includes(args.category || '')) throw new CurationError(`category must be one of: ${MAIN_CATEGORY_IDS.join(', ')}`)
    await saveHandpickedPicks({ city, picks: cur.filter((p) => p.category !== args.category), by: args.by })
    return { city, category: args.category, slot: null }
  }
  const at = cur.findIndex((p) => p.experienceId === args.experienceId)
  const old = at >= 0 ? cur[at] : null
  const mine = { experienceId: args.experienceId, from: args.from === undefined ? old?.from ?? null : args.from, until: args.until === undefined ? old?.until ?? null : args.until, note: args.note }
  const rest: { experienceId: string; from?: string | null; until?: string | null; note?: string | null }[] = cur.filter((p) => p.experienceId !== args.experienceId)
  const pos = args.position && args.position >= 1 ? Math.min(args.position - 1, rest.length) : at >= 0 ? Math.min(at, rest.length) : rest.length
  rest.splice(pos, 0, mine)
  const r = await saveHandpickedPicks({ city, picks: rest, by: args.by })
  const saved = r.picks.find((p) => p.experienceId === args.experienceId)
  if (!saved) throw new CurationError('that listing is no longer live, so it was taken out of Handpicked')
  return { city, category: saved.category, slot: { experienceId: saved.experienceId, from: saved.from, until: saved.until } as HandpickedSlot, title: saved.title, position: r.picks.indexOf(saved) + 1 }
}

/** Take one listing out of an area's picks. */
export async function removeHandpicked(args: { city: string; experienceId: string; by: string }) {
  const city = String(args.city || '').toLowerCase()
  const cur = (await getHandpickedPicks())[city] ?? []
  if (!cur.some((p) => p.experienceId === args.experienceId)) throw new CurationError('that listing is not handpicked in this area')
  return saveHandpickedPicks({ city, picks: cur.filter((p) => p.experienceId !== args.experienceId), by: args.by })
}

// ── Featured tonight (config/featured) ──────────────────────────────────────
//   config/featured.picks[<area>] = [{ experienceId, from, until }, …]   booked, in order
//   config/featured.byCity[<area>] = { experienceId }                     showing now
// The apps read `byCity`: it is the first pick whose dates include today and
// that members can open, and the scheduled jobs keep it in step.
type FeaturedPick = Dates & { experienceId: string }
type Live = Map<string, FirebaseFirestore.DocumentData>
export async function getFeatured(): Promise<{ picks: Record<string, FeaturedPick[]>; now: Record<string, string> }> {
  const d = (await adminDb().collection('config').doc('featured').get()).data() ?? {}
  const byCity = (d.byCity ?? {}) as Record<string, { experienceId?: string }>, picks = { ...(d.picks ?? {}) } as Record<string, FeaturedPick[]>
  const now: Record<string, string> = {}
  for (const [area, v] of Object.entries(byCity)) {
    if (!v?.experienceId) continue
    now[area] = v.experienceId
    if (!Array.isArray(picks[area])) picks[area] = [{ experienceId: v.experienceId, from: null, until: null }]
  }
  return { picks, now }
}
const showing = (list: FeaturedPick[], live: Live, now: number) => list.find((p) => {
  const e = live.get(p.experienceId)
  return !!e && e.status === 'published' && inApp(e) && !isTakenDown(e, now) && activeOn(p, dakarDay(now))
})?.experienceId ?? null

export async function saveFeaturedPicks(args: { city: string; picks: ({ experienceId: string; from?: string | null; until?: string | null } & Noted)[]; by: string; now?: number }) {
  const db = adminDb(), city = String(args.city || '').toLowerCase(), now = args.now ?? Date.now()
  const areas = await enabledAreas()
  if (!areas.some((a) => a.id === city)) throw new CurationError(`"${city}" is not an area: ${areas.map((a) => a.id).join(', ')}`)
  if (args.picks.length > 20) throw new CurationError('at most 20 picks per area')
  const next: FeaturedPick[] = [], title = new Map<string, string>(), live: Live = new Map()
  const before = (await getFeatured()).picks[city] ?? [], had = new Set(before.map((p) => p.experienceId))
  for (const p of args.picks) {
    const id = String(p.experienceId || '')
    if (!id || live.has(id)) continue
    const when = dates(p), snap = await db.collection('experiences').doc(id).get(), e = snap.data()
    if (had.has(id) && (!e || e.status !== 'published' || !inApp(e))) continue
    if (!snap.exists || !e) throw new CurationError('that listing does not exist')
    if (e.status !== 'published') throw new CurationError(`"${e.title}" is ${e.status}; only a published listing can be featured`)
    if (!inApp(e)) throw new CurationError(`"${e.title}" is on the website only`)
    if (city !== ALL_AREA && String(e.city || '').toLowerCase() !== city) throw new CurationError(`"${e.title}" is in ${e.city}, not ${city}`)
    live.set(id, e); title.set(id, String(e.title || '')); next.push({ experienceId: id, ...when })
  }
  const shown = showing(next, live, now)
  const ref = db.collection('config').doc('featured')
  await ref.set({ updatedAt: FieldValue.serverTimestamp(), updatedByEmail: args.by }, { merge: true })
  await ref.update(new FieldPath('picks', city), next, new FieldPath('byCity', city), shown ? { experienceId: shown } : FieldValue.delete())
  await saveNotes(`featured:${city}:`, args.picks.filter((p) => next.some((n) => n.experienceId === p.experienceId)).map((p) => ({ id: p.experienceId, note: p.note })), args.by)
  await logSpots('featured', { city }, before.map((p) => ({ ...p, id: p.experienceId })), next.map((p) => ({ ...p, id: p.experienceId, title: title.get(p.experienceId) })), args.by)
  return { city, showing: shown, picks: next.map((p) => ({ ...p, title: title.get(p.experienceId) ?? '' })) }
}
/** Put what shows in step with the dates and with what is still live.
 *  Areas never saved with dates are left exactly as they are. */
export async function syncFeatured(args: { now: number; dry?: boolean; live: Live }): Promise<string[]> {
  const ref = adminDb().collection('config').doc('featured'), d = (await ref.get()).data() ?? {}, changed: string[] = []
  for (const [area, list] of Object.entries((d.picks ?? {}) as Record<string, FeaturedPick[]>)) {
    const want = showing(list, args.live, args.now), has = d.byCity?.[area]?.experienceId ?? null
    if (want === has) continue
    changed.push(area)
    if (!args.dry) await ref.update(new FieldPath('byCity', area), want ? { experienceId: want } : FieldValue.delete())
  }
  return changed
}
/** The billing record: one line per spot that started, changed dates or ended. */
async function logSpots(kind: 'featured' | 'new_on_palmera', extra: Record<string, unknown>, before: (Dates & { id: string })[], after: (Dates & { id: string; title?: string })[], by: string) {
  const log = adminDb().collection('admin_actions'), was = new Map(before.map((p) => [p.id, p])), is = new Set(after.map((p) => p.id)), at = new Date()
  for (const p of after) { const o = was.get(p.id); if (!o || o.from !== p.from || o.until !== p.until) await log.add({ kind: `${kind}_set`, ...extra, id: p.id, title: p.title ?? '', from: p.from, until: p.until, by, at }) }
  for (const o of before) if (!is.has(o.id)) await log.add({ kind: `${kind}_cleared`, ...extra, id: o.id, by, at })
}

// ── New on Palmera (config/newOnPalmera) ────────────────────────────────────
//   config/newOnPalmera.picks = [{ companyId, from, until, since }, …]
//   Businesses, for all of Senegal, in the order to show. Nothing is added by
//   itself; `since` is the day the business's first listing went live.
export async function getNewPicks(): Promise<NewPick[]> {
  return ((await adminDb().collection('config').doc('newOnPalmera').get()).data()?.picks ?? []) as NewPick[]
}
export interface NewView { picks: (NewPick & { note: string; name: string; live: number })[]; suggested: { companyId: string; name: string; since: string }[]; businesses: { id: string; name: string; live: number }[] }
async function liveDates(now: number) {
  const db = adminDb()
  const [exps, stored] = await Promise.all([db.collection('experiences').where('status', '==', 'published').select('companyId', 'createdAt', 'demo', 'shownOn').get(), db.collection('admin_settings').doc('first_live').get()])
  const live = exps.docs.map((d) => d.data()).filter((e) => e.demo !== true), count: Record<string, number> = {}
  for (const e of live) if (inApp(e)) count[String(e.companyId)] = (count[String(e.companyId)] || 0) + 1
  return { count, days: firstLive(live.map((e) => ({ companyId: String(e.companyId || ''), createdAt: toMs(e.createdAt) })), stored.exists ? (stored.data()?.days ?? {}) as Record<string, string> : null, now).dates }
}
export async function newOnPalmera(now = Date.now()): Promise<NewView> {
  const [picks, notes, cos, { count, days }] = await Promise.all([getNewPicks(), getNotes(), adminDb().collection('companies').select('name').get(), liveDates(now)])
  const name = new Map(cos.docs.map((d) => [d.id, String(d.data().name || '').trim()])), on = new Set(picks.map((p) => p.companyId)), after = dakarDay(now - SUGGEST_DAYS * 86400_000)
  return {
    picks: withNotes('new:', picks, (p) => p.companyId, notes).map((p) => ({ ...p, name: name.get(p.companyId) || '', live: count[p.companyId] || 0 })),
    suggested: Object.entries(days).filter(([id, d]) => d >= after && count[id] && name.get(id) && !on.has(id)).map(([companyId, since]) => ({ companyId, since, name: name.get(companyId)! })).sort((a, b) => b.since.localeCompare(a.since)),
    businesses: [...name].filter(([, n]) => n).map(([id, n]) => ({ id, name: n, live: count[id] || 0 })).sort((a, b) => a.name.localeCompare(b.name)),
  }
}
export async function saveNewPicks(args: { picks: ({ companyId: string; from?: string | null; until?: string | null } & Noted)[]; by: string; now?: number }): Promise<NewPick[]> {
  const db = adminDb(), next: NewPick[] = [], title = new Map<string, string>()
  if (args.picks.length > 60) throw new CurationError('at most 60 businesses')
  const { days } = await liveDates(args.now ?? Date.now())
  const before = await getNewPicks(), had = new Set(before.map((p) => p.companyId))
  for (const p of args.picks) {
    const id = String(p.companyId || '')
    if (!/^[A-Za-z0-9_-]{4,128}$/.test(id)) throw new CurationError('that business does not exist')
    if (title.has(id)) continue
    const when = dates(p), co = await db.collection('companies').doc(id).get()
    if (had.has(id) && !co.exists) continue
    if (!co.exists || !String(co.data()?.name || '').trim()) throw new CurationError('that business does not exist')
    title.set(id, String(co.data()!.name)); next.push({ companyId: id, ...when, since: days[id] ?? null })
  }
  await db.collection('config').doc('newOnPalmera').set({ picks: next, updatedAt: FieldValue.serverTimestamp() })
  await saveNotes('new:', args.picks.filter((p) => title.has(p.companyId)).map((p) => ({ id: p.companyId, note: p.note })), args.by)
  await logSpots('new_on_palmera', {}, before.map((p) => ({ ...p, id: p.companyId })), next.map((p) => ({ ...p, id: p.companyId, title: title.get(p.companyId) })), args.by)
  return next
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
