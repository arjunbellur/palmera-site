// The same push twice to the same people. On Dec 24 one event went to Dakar
// and then to everyone, so the members in Dakar got it twice. Pure: the send
// path (src/lib/push-requests.ts) asks this before it writes anything.
export interface PastPush { id: string; title: string; titleEn?: string | null; audience: string; audienceText?: string | null; companyId: string | null; experienceId: string | null; status: string; at: number; sentCount: number | null }
export interface NewPush { titles: string[]; audience: string; companyId: string | null; experienceId: string | null; at: number }

const HOUR = 3600_000
/** The same words count for two days; the same listing, in other words, for half an hour. */
export const SAME_WORDS_MS = 48 * HOUR, SAME_LISTING_MS = HOUR / 2
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Two audiences with nobody in common: two different cities. Any other pair may share people. */
export const mayOverlap = (a: string, b: string) => !(a.startsWith('city:') && b.startsWith('city:') && a !== b)

/** The most recent push that some of these people already got, or will get. */
export function repeatOf(next: NewPush, past: PastPush[]): PastPush | null {
  const words = next.titles.map(plain).filter(Boolean)
  return past.filter((p) => {
    if (p.status === 'cancelled' || p.status === 'failed' || !mayOverlap(next.audience, p.audience)) return false
    const apart = Math.abs(next.at - p.at)
    const sameWords = [p.title, p.titleEn ?? ''].map(plain).some((t) => t && words.includes(t))
    return (sameWords && apart < SAME_WORDS_MS) || (!!next.experienceId && next.experienceId === p.experienceId && apart < SAME_LISTING_MS)
  }).sort((a, b) => b.at - a.at)[0] ?? null
}
