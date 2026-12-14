// The order listings are shown in. Palmera can pin an order for any list
// (config/ordering, written from the admin and the connector); where nothing
// is pinned, the default applies: dated events first, soonest at the top,
// then everyday listings; an event whose date has passed drops off.
// Pure and shared by the admin, the connector and (as a contract) the apps.
import { MAIN_CATEGORY_IDS } from '@/lib/categories'

export type OrderList = 'trending' | 'category' | 'company'
export const ORDER_MAX = 200

/** The key of one list inside config/ordering.lists. */
export function orderKey(a: { list: OrderList; area?: string; category?: string; companyId?: string }): string {
  if (a.list === 'company') return `company:${a.companyId}`
  const area = String(a.area || 'all').toLowerCase()
  return a.list === 'trending' ? `trending:${area}` : `category:${area}:${a.category}`
}
export function validOrderKey(key: string): boolean {
  const [list, x, y, ...rest] = key.split(':')
  if (rest.length) return false
  if (list === 'company') return /^[A-Za-z0-9_-]{4,128}$/.test(x || '') && y === undefined
  if (list === 'trending') return /^[a-z0-9_-]{2,40}$/.test(x || '') && y === undefined
  if (list === 'category') return /^[a-z0-9_-]{2,40}$/.test(x || '') && (MAIN_CATEGORY_IDS as readonly string[]).includes(y || '')
  return false
}

interface Listing { id?: string; title?: string; status?: string; city?: string | null; mainCategory?: string | null; companyId?: string | null; scheduleType?: string | null; eventDate?: unknown; eventEnd?: unknown }
const ms = (v: unknown): number | null => {
  if (!v) return null
  const t = v as { toMillis?: () => number; toDate?: () => Date; seconds?: number; _seconds?: number }
  if (typeof t.toMillis === 'function') return t.toMillis()
  if (typeof t.toDate === 'function') return t.toDate().getTime()
  const s = t.seconds ?? t._seconds
  if (typeof s === 'number') return s * 1000
  const d = new Date(v as string | number | Date).getTime()
  return Number.isNaN(d) ? null : d
}

/** A dated event's start, in ms. null = an everyday listing. */
export function eventStart(e: Listing): number | null { return e.scheduleType === 'one_time' ? ms(e.eventDate) : null }
/** Is this a dated event that is already over? (It ends at eventEnd, else 12 h after it starts.) */
export function isPastEvent(e: Listing, now = Date.now()): boolean {
  const start = eventStart(e)
  if (start === null) return false
  return (ms(e.eventEnd) ?? start + 12 * 3600 * 1000) < now
}
/** Which live listings belong to a list. */
export function inList<T extends Listing>(all: T[], key: string): T[] {
  const [list, x, y] = key.split(':')
  return all.filter((e) => e.status === 'published' && (
    list === 'company' ? e.companyId === x
      : (x === 'all' || String(e.city || '').toLowerCase() === x) && (list === 'trending' || e.mainCategory === y)))
}
/** Default order: dated events soonest first, then everyday listings by name; past events dropped. */
export function defaultOrder<T extends Listing>(items: T[], now = Date.now()): T[] {
  return items.filter((e) => !isPastEvent(e, now)).sort((a, b) => {
    const A = eventStart(a), B = eventStart(b)
    if (A !== null && B !== null) return A - B
    if (A !== null) return -1
    if (B !== null) return 1
    return String(a.title || '').localeCompare(String(b.title || ''))
  })
}
/** The order to show: the pinned ids first, in their order, then everything else by default. */
export function effectiveOrder<T extends Listing>(items: T[], pinned: string[] | undefined, now = Date.now()): T[] {
  const live = defaultOrder(items, now)
  if (!pinned?.length) return live
  const by = new Map(live.map((e) => [e.id, e]))
  const first = pinned.map((id) => by.get(id)).filter((e): e is T => !!e)
  const taken = new Set(first.map((e) => e.id))
  return [...first, ...live.filter((e) => !taken.has(e.id))]
}
