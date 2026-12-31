// Where a listing shows, and until when. Pure: shared by the editor, the
// website, the connector and the job that takes past events down.
import type { Experience } from './schema'

const HOUR = 3600_000, DAY = 24 * HOUR
type Listing = Partial<Pick<Experience, 'scheduleType' | 'shownOn' | 'webCheckout' | 'demo' | 'status'>> & { eventDate?: unknown; eventEnd?: unknown; takedownSkippedAt?: unknown }

/** Any date the database, the browser or JSON can hold, in ms. */
export function toMs(v: unknown): number | null {
  if (!v) return null
  const t = v as { toMillis?: () => number; toDate?: () => Date; seconds?: number; _seconds?: number }
  if (typeof t.toMillis === 'function') return t.toMillis()
  if (typeof t.toDate === 'function') return t.toDate().getTime()
  const s = t.seconds ?? t._seconds
  if (typeof s === 'number') return s * 1000
  const d = new Date(v as string | number | Date).getTime()
  return Number.isNaN(d) ? null : d
}

// ── When an event comes off (Jordan, Dec 29 #109) ───────────────────────────
/** A one-time event comes off Palmera at 12:00 noon, Dakar time (= UTC), on
 *  the calendar day it ENDS, or at its end when it ends after noon. An end
 *  that is missing or not after the start is read as 12 hours after the
 *  start. Never before the end. Null = this listing never comes off. */
export function takedownAt(e: Listing): number | null {
  if (e.scheduleType !== 'one_time') return null
  const start = toMs(e.eventDate)
  if (start === null) return null
  const given = toMs(e.eventEnd), end = given !== null && given > start ? given : start + 12 * HOUR
  return Math.max(end, Math.floor(end / DAY) * DAY + 12 * HOUR)
}
/** Past its takedown, and nobody put it back for this same date. */
export function isTakenDown(e: Listing, now: number): boolean {
  const at = takedownAt(e)
  return at !== null && at <= now && toMs(e.takedownSkippedAt) !== at
}
/** Written whenever a person publishes a listing. Putting a past event back
 *  is remembered against its takedown time, so the job leaves it alone;
 *  giving it a new date makes the rule apply again. */
export function publishFields(e: Listing, now = Date.now()): { takenDownAt: null; takedownSkippedAt: Date | null } {
  const at = takedownAt(e)
  return { takenDownAt: null, takedownSkippedAt: at !== null && at <= now ? new Date(at) : null }
}

// ── Where it shows (Jordan, Dec 24 to 28 #103) ──────────────────────────────
export type ShownOn = 'app' | 'website' | 'both'
export const SHOWN_ON: readonly ShownOn[] = ['app', 'website', 'both']
/** Missing = as before the field existed: the app, and the website when
 *  `webCheckout` is on. */
export const shownOnOf = (e: Listing): ShownOn => e.shownOn ?? (e.webCheckout ? 'both' : 'app')
export const inApp = (e: Listing) => e.shownOn !== 'website'
export const onWebsite = (e: Listing) => e.webCheckout === true && e.shownOn !== 'app'
/** `webCheckout` is what the website looks up, so the two are saved together. */
export const shownOnFields = (v: ShownOn): { shownOn: ShownOn; webCheckout: boolean } => ({ shownOn: v, webCheckout: v !== 'app' })
