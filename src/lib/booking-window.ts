// How long a booking stays "live" (Jordan, Dec 21 #49): until the listing's
// end time plus one hour, even past midnight. At the Launch Party (8 PM to
// 2 AM) every booking left "upcoming" at midnight. A booking carries only its
// start, so the end comes from the listing when it is a one-time event, and
// otherwise from the same six hours the apps assume.
import type { Booking, Experience } from './schema'

const HOUR = 3600e3
const DEFAULT_RUN = 6 * HOUR
const GRACE = HOUR

type Stamp = { toDate?: () => Date } | Date | string | number | null | undefined
const asDate = (v: Stamp): Date | null => {
  if (!v) return null
  if (v instanceof Date) return v
  if (typeof v === 'object' && typeof v.toDate === 'function') return v.toDate()
  const d = new Date(v as string | number)
  return isNaN(d.getTime()) ? null : d
}

/** Listing id → its event's end, for the listings that have one. */
export function eventEnds(experiences: Pick<Experience, 'id' | 'eventDate' | 'eventEnd'>[]): Map<string, { start: number; end: number }> {
  const m = new Map<string, { start: number; end: number }>()
  for (const e of experiences) {
    const s = asDate(e.eventDate as Stamp), en = asDate(e.eventEnd as Stamp)
    if (e.id && s && en && en.getTime() > s.getTime()) m.set(e.id, { start: s.getTime(), end: en.getTime() })
  }
  return m
}

/** The moment a booking stops being upcoming. Null when it has no date. */
export function liveUntil(b: Pick<Booking, 'scheduledFor' | 'experienceId'>, ends?: Map<string, { start: number; end: number }>): number | null {
  const s = asDate(b.scheduledFor as Stamp)
  if (!s) return null
  const ev = ends?.get(b.experienceId)
  // The listing's own end counts only for a booking on that event's date.
  const run = ev && Math.abs(ev.start - s.getTime()) < 12 * HOUR ? Math.max(ev.end - s.getTime(), HOUR) : DEFAULT_RUN
  return s.getTime() + run + GRACE
}
export const isOver = (b: Pick<Booking, 'scheduledFor' | 'experienceId'>, ends?: Map<string, { start: number; end: number }>, now = Date.now()) => {
  const u = liveUntil(b, ends)
  return u !== null && now > u
}
/** On now or later today: what the door works from, past midnight included. */
export const isTonight = (b: Pick<Booking, 'scheduledFor' | 'experienceId'>, ends?: Map<string, { start: number; end: number }>, now = Date.now()) => {
  const s = asDate(b.scheduledFor as Stamp)
  if (!s) return false
  const n = new Date(now)
  const sameDay = s.getDate() === n.getDate() && s.getMonth() === n.getMonth() && s.getFullYear() === n.getFullYear()
  return sameDay || (s.getTime() < now && !isOver(b, ends, now))
}
