// The three paid spots on the home page: New on Palmera, Featured tonight and
// Handpicked for You (Jordan, Dec 24 to 28 #88). Same controls for each: an
// ordered list, optional first and last day, and a private note. Pure.
export interface Dates { from: string | null; until: string | null }
export const NOTE_MAX = 200
/** Today in Dakar (= UTC), YYYY-MM-DD. */
export const dakarDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10)
/** Both days included. */
export const activeOn = (p: Partial<Dates>, day: string) => (!p.from || p.from <= day) && (!p.until || p.until >= day)

export interface NewPick extends Dates { companyId: string; /** The day its first listing went live, for "joined 3 days ago". */ since: string | null }
export const SUGGEST_DAYS = 30

/** The day each business's first listing went live. `stored` is kept by the
 *  job; the first time, there is nothing stored, and the oldest live listing
 *  tells. After that a business not stored yet has only just gone live. */
export function firstLive(live: { companyId: string; createdAt: number | null }[], stored: Record<string, string> | null, now: number): { dates: Record<string, string>; added: Record<string, string> } {
  const added: Record<string, string> = {}
  for (const e of live) {
    if (!e.companyId || stored?.[e.companyId]) continue
    const day = dakarDay(stored ? now : e.createdAt ?? now)
    if (!added[e.companyId] || day < added[e.companyId]) added[e.companyId] = day
  }
  return { dates: { ...(stored ?? {}), ...added }, added }
}
