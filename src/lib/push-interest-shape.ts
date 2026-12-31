// Members by what they like (Jordan, Dec 28: 105). Shared by the browser and
// the server; the counting is in push-interests.ts.
import { MAIN_CATEGORIES, type MainCategoryId } from './categories'

/** The main categories, plus Nightlife, which is part of Entertainment. */
export type InterestCategory = MainCategoryId | 'nightlife'
export const INTEREST_CATEGORIES: { id: InterestCategory; en: string }[] = [...MAIN_CATEGORIES.map((c) => ({ id: c.id, en: c.en })), { id: 'nightlife', en: 'Nightlife' }]
export type InterestSource = 'picked' | 'booked' | 'favourited'
export const INTEREST_SOURCES: { id: InterestSource; en: string }[] = [{ id: 'picked', en: 'Picked at sign-up' }, { id: 'booked', en: 'Booked' }, { id: 'favourited', en: 'Favourited' }]
/** A member is in when ANY source matches ANY category, and they are in the city (when one is set). */
export interface Interest { categories: InterestCategory[]; sources: InterestSource[]; city: string | null }

export function readInterest(v: unknown): Interest | null {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const pick = <T extends string>(x: unknown, all: { id: T }[]): T[] => all.map((a) => a.id).filter((id) => Array.isArray(x) && x.includes(id))
  const categories = pick(o.categories, INTEREST_CATEGORIES), sources = pick(o.sources, INTEREST_SOURCES), city = o.city ? String(o.city).toLowerCase() : null
  // A value we do not know must never widen the audience.
  const known = (x: unknown, n: number) => Array.isArray(x) && new Set(x).size === n
  if (!categories.length || !sources.length || !known(o.categories, categories.length) || !known(o.sources, sources.length) || (city && !/^[a-z0-9_-]{2,40}$/.test(city))) return null
  return { categories, sources, city }
}
export function interestLabel(i: Interest): string {
  const name = <T extends string>(ids: T[], all: { id: T; en: string }[]) => ids.map((x) => all.find((a) => a.id === x)?.en ?? x).join(', ')
  return `${name(i.categories, INTEREST_CATEGORIES)} (${name(i.sources, INTEREST_SOURCES).toLowerCase()})${i.city ? ` · ${i.city.charAt(0).toUpperCase()}${i.city.slice(1)}` : ''}`
}
