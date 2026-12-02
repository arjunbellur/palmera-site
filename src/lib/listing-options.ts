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
    for (const o of g.options) {
      const { id, _isNew, ...data } = o
      void _isNew
      // An id the store does not have (a duplicated listing's copies, or an
      // id used twice) becomes a new document rather than being trusted.
      const keep = !!id && existingIds.has(id) && !kept.has(id)
      if (keep) kept.add(id!)
      sets.push({ id: keep ? id! : null, data })
    }
  }
  return { sets, deletes: [...existingIds].filter((id) => !kept.has(id)) }
}
