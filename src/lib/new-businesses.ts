// "New on Palmera" on the website: the businesses an admin put in the list,
// in that order, on the days they are booked for (Jordan, Dec 24 to 28 #88).
// Server only. Cached for two minutes.
import { unstable_cache } from 'next/cache'
import { adminDb } from '@/lib/firebase-admin'
import { activeOn, dakarDay, type NewPick } from './placements'
import { inApp, isTakenDown, toMs } from './listing-window'
import { categoryLabel, isMainCategoryId } from './categories'

export interface NewBusiness { id: string; name: string; image: string; logo: string; category: { fr: string; en: string }; city: string; listings: number; /** Its newest listing, opened by the card. */ open: string }

export async function readNewBusinesses(now = Date.now()): Promise<NewBusiness[]> {
  try {
    const db = adminDb(), day = dakarDay(now)
    const picks = (((await db.collection('config').doc('newOnPalmera').get()).data()?.picks ?? []) as NewPick[]).filter((p) => p?.companyId && activeOn(p, day))
    if (!picks.length) return []
    const cities = new Map((((await db.collection('config').doc('markets').get()).data()?.cities ?? []) as { id: string; name?: string }[]).map((m) => [String(m.id).toLowerCase(), String(m.name || m.id)]))
    const rows = await Promise.all(picks.map(async (p): Promise<NewBusiness | null> => {
      const [co, ex] = await Promise.all([db.collection('companies').doc(p.companyId).get(), db.collection('experiences').where('companyId', '==', p.companyId).get()])
      const c = co.data()
      // Only what any member can open in the app.
      const live = ex.docs.map((d) => ({ id: d.id, e: d.data() })).filter(({ e }) => e.status === 'published' && e.demo !== true && e.private !== true && !(Array.isArray(e.visibleTo) && e.visibleTo.length) && inApp(e) && !isTakenDown(e, now)).sort((a, b) => (toMs(b.e.createdAt) ?? 0) - (toMs(a.e.createdAt) ?? 0))
      if (!c || c.active === false || !live.length) return null
      const first = live[0].e, cat = (isMainCategoryId(first.mainCategory) ? first.mainCategory : null)
      return { id: p.companyId, name: String(c.name || '').trim(), image: String(c.heroPhoto || live.find((x) => x.e.img)?.e.img || ''), logo: String(c.logo || ''), category: { fr: categoryLabel(cat, null, 'fr'), en: categoryLabel(cat, null, 'en') }, city: cities.get(String(c.city || first.city || '').toLowerCase()) ?? '', listings: live.length, open: live[0].id }
    }))
    return rows.filter((r): r is NewBusiness => !!r && !!r.name)
  } catch (e) { console.error('new businesses failed:', e); return [] }
}
export const getNewBusinesses = unstable_cache(() => readNewBusinesses(), ['new-businesses-1'], { revalidate: 120 })
