// The French text of a listing: title, what is included, highlights, and the
// names of its choices and extras. These are the fields the app already shows
// to members reading in French; its server fills the empty ones after a save.
// `i18nAuto.fields` names the ones a machine wrote (they follow the original
// when it changes). A field typed by hand is taken off that list, so it stays.
import type { Experience, Option, OptionGroup } from './schema'

export type FrenchGroup = OptionGroup & { options: Option[] }
export type FrenchBy = 'hand' | 'machine'
export type FrenchKey = string // 'title' | 'includes' | 'highlights' | 'group:<id>' | 'name:<id>:<n>' | 'description:<id>:<n>'
export interface FrenchRow { key: FrenchKey; source: string; value: string; auto: boolean; long: boolean }

const LISTING = { title: 'titleFr', includes: 'includesFr', highlights: 'highlightsFr' } as const
type ListingKey = keyof typeof LISTING
const lines = (v: unknown) => (Array.isArray(v) ? v.filter(Boolean).join('\n') : String(v ?? ''))
const list = (v: string) => v.split('\n').map((x) => x.trim()).filter(Boolean)
const mark = (auto: { fields?: string[] } | null | undefined, field: string, on: boolean) => {
  const rest = (auto?.fields ?? []).filter((f) => f !== field)
  return { ...(auto ?? {}), fields: on ? [...rest, field] : rest }
}

/** Every text that has a French version, in the order of the listing. */
export function frenchRows(form: Partial<Experience>, groups: FrenchGroup[]): FrenchRow[] {
  const rows: FrenchRow[] = (Object.keys(LISTING) as ListingKey[]).map((k) => ({
    key: k, source: lines(form[k]), value: lines(form[LISTING[k]]), auto: !!form.i18nAuto?.fields?.includes(LISTING[k]), long: k !== 'title',
  }))
  for (const g of groups) {
    rows.push({ key: `group:${g.id}`, source: g.name || '', value: g.nameFr || '', auto: !!form.groupsFrAuto?.includes(g.id), long: false })
    g.options.forEach((o, i) => rows.push(
      { key: `name:${g.id}:${i}`, source: o.name || '', value: o.nameFr || '', auto: !!o.i18nAuto?.fields?.includes('nameFr'), long: false },
      { key: `description:${g.id}:${i}`, source: o.description || '', value: o.descriptionFr || '', auto: !!o.i18nAuto?.fields?.includes('descriptionFr'), long: true },
    ))
  }
  return rows.filter((r) => r.source.trim())
}

/** What the Translate button fills: empty, or written by a machine before.
 *  Words typed by hand are never replaced. */
export const toTranslate = (rows: FrenchRow[]) => rows.filter((r) => !r.value.trim() || r.auto)

/** The listing with one French text changed (its own fields only). */
export function frenchForm(form: Partial<Experience>, key: FrenchKey, value: string, by: FrenchBy): Partial<Experience> {
  const auto = by === 'machine' && !!value.trim()
  if (key.startsWith('group:')) {
    const id = key.slice(6), rest = (form.groupsFrAuto ?? []).filter((x) => x !== id)
    return { ...form, groupsFrAuto: auto ? [...rest, id] : rest }
  }
  if (!(key in LISTING)) return form
  const field = LISTING[key as ListingKey]
  const stored = key === 'title' ? value || null : by === 'machine' ? list(value) : value ? value.split('\n') : null
  return { ...form, [field]: stored, i18nAuto: mark(form.i18nAuto, field, auto) }
}

/** The choices and extras with one French text changed. */
export function frenchGroups<G extends FrenchGroup>(groups: G[], key: FrenchKey, value: string, by: FrenchBy): G[] {
  const auto = by === 'machine' && !!value.trim()
  if (key.startsWith('group:')) return groups.map((g) => (g.id === key.slice(6) ? { ...g, nameFr: value || null, nameFrSrc: auto ? g.name : null } : g))
  const m = /^(name|description):(.+):(\d+)$/.exec(key)
  if (!m) return groups
  const field = m[1] === 'name' ? 'nameFr' : 'descriptionFr'
  return groups.map((g) => (g.id !== m[2] ? g : { ...g, options: g.options.map((o, i) => (i === Number(m[3]) ? { ...o, [field]: value || null, i18nAuto: mark(o.i18nAuto, field, auto) } : o)) }))
}

/** Ready to store: typed lists lose their blank lines, an empty one is null. */
export function cleanFrench(form: Partial<Experience>): Partial<Experience> {
  const out: Partial<Experience> = {}
  for (const f of ['includesFr', 'highlightsFr'] as const) if (form[f] !== undefined) { const v = list(lines(form[f])); out[f] = v.length ? v : null }
  if (form.titleFr !== undefined) out.titleFr = form.titleFr?.trim() || null
  return out
}
