// One night of numbered tables (Jordan, Dec 22 #83): which are free, booked,
// being paid for, or blocked by hand. Pure. The apps read the same records
// (`table_holds`), so the night, the id and "still held" follow their rules.
const HOUR = 3600e3
/** How long a table is kept for someone who is paying. */
export const PAYING_MS = 20 * 60e3
const DEAD = ['cancelled', 'declined', 'refunded', 'expired']

export interface TableHold { expId: string; optionId: string; night: string; number: string; bookingId: string; uid: string; at: number; blocked?: boolean; note?: string; by?: string }
export interface HoldBooking { status?: string; customerName?: string; payment?: { status?: string } | null }
export type TableState = 'free' | 'booked' | 'paying' | 'blocked'
export interface NightTable { number: string; state: TableState; guest?: string; bookingId?: string; note?: string; by?: string; x?: number; y?: number }
export interface NightType { optionId: string; name: string; color: string | null; tables: NightTable[] }
export interface TableNight { night: string; fixed: boolean; past: boolean; plan: string | null; types: NightType[] }

/** The night a moment belongs to: until 06:00 it is still the night before. */
export function nightOf(at: number): string { return new Date(at - 6 * HOUR).toISOString().slice(0, 10) }
export function isNight(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false
  const t = Date.parse(v)
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v
}
/** 06:00 the morning after. */
export const nightEnd = (night: string) => Date.parse(night) + 30 * HOUR
/** A block's time is in the future, which keeps it taken in the apps; it then
 *  lapses by itself a day after the night is over. */
export const blockedUntil = (night: string) => nightEnd(night) + 24 * HOUR
export const holdId = (expId: string, optionId: string, night: string, number: string) =>
  [expId, optionId, night, number].join('_').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 400)

const bookingLive = (b?: HoldBooking | null) => {
  if (!b || DEAD.includes(String(b.status || ''))) return false
  return b.status === 'confirmed' || b.status === 'completed' || b.payment?.status === 'completed'
}
export function holdLive(h: Partial<TableHold> | null | undefined, b: HoldBooking | null | undefined, now: number): boolean {
  if (!h) return false
  return now - Number(h.at || 0) < PAYING_MS || bookingLive(b)
}
export function tableState(h: Partial<TableHold> | null | undefined, b: HoldBooking | null | undefined, now: number): TableState {
  if (!h || !holdLive(h, b, now)) return 'free'
  if (h.blocked === true) return 'blocked'
  return bookingLive(b) ? 'booked' : 'paying'
}
