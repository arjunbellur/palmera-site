// What a listing save has to do to the `options` subcollection, worked out
// from what is stored and what the editor holds. Pure, so it can be tested
// without a database; `saveExperienceWithOptions` turns the plan into ONE
// write batch.
import type { Option, OptionGroup } from './schema'

type EditorOption = Option & { _isNew?: boolean }
export type EditorGroups = (OptionGroup & { options: EditorOption[] })[]

export interface OptionPlan {
  /** Options to write. `id` is the existing document to overwrite, or null for a new one. */
  sets: { id: string | null; data: Omit<Option, 'id'> }[]
  /** Stored options the editor no longer has: delete these. */
  deletes: string[]
}

export function planOptionWrites(existing: Option[], groups: EditorGroups): OptionPlan {
  const existingIds = new Set(existing.map((o) => o.id).filter((x): x is string => !!x))
  const kept = new Set<string>()
  const sets: OptionPlan['sets'] = []
  for (const g of groups) {
    // Cheapest first inside each set, the order guests see in the apps
    // (Eric, Dec 4, item 16). Equal prices keep the order the editor had.
    cheapestFirst(g.options).forEach((o, index) => {
      const { id, _isNew, ...raw } = o
      void _isNew
      // Eric (Dec 4): never write undefined to Firestore.
      const data = { ...raw, sortOrder: index, perNight: !!raw.perNight, availableUntil: raw.availableUntil ?? null,
                     peopleIncluded: raw.peopleIncluded && raw.peopleIncluded > 0 ? raw.peopleIncluded : null }
      // An id the store does not have (a duplicated listing's copies, or an
      // id used twice) becomes a new document rather than being trusted.
      const keep = !!id && existingIds.has(id) && !kept.has(id)
      if (keep) kept.add(id!)
      sets.push({ id: keep ? id! : null, data })
    })
  }
  return { sets, deletes: [...existingIds].filter((id) => !kept.has(id)) }
}

/** Options in the order guests see them: price ascending, ties in their
 *  current order. Used by the editor's save and by the AI connector. */
export function cheapestFirst<T extends { price?: number | null }>(options: T[]): T[] {
  return options.map((o, i) => ({ o, i })).sort((a, b) => (a.o.price || 0) - (b.o.price || 0) || a.i - b.i).map((x) => x.o)
}
