// A partner's own copy of the Partnership Agreement: its shape, the checks it
// must pass before it is stored, and how it compares with the standard text.
// Pure (no database), so the admin editor and the server share one definition.
//
// The standard text comes with the site (src/lib/partner-agreement.ts) unless an
// admin saved a newer one; pass that one as `std`. A partner's copy starts as that text and is changed section by
// section; each section remembers which standard section it came from
// (`origin`), so "what is different for this partner" survives sections being
// added or removed.
import { AGREEMENT_V20, AGREEMENT_VERSION, SECTION_12A, getAgreement, type AgreementBlock, type AgreementContent, type AgreementLocale, type AgreementSection } from './partner-agreement'

export type ContractSection = AgreementSection & {
  /** Index of the standard section this one started as; null for a section
   *  written for this partner. */
  origin: number | null
}
export interface ContractContent extends AgreementContent { sections: ContractSection[] }
export type ContractPair = Record<AgreementLocale, ContractContent>
export const CONTRACT_LOCALES: AgreementLocale[] = ['en', 'fr']

/** What `signoff.agreementVersion` holds for a partner-specific contract. */
export const CUSTOM_PREFIX = 'custom-'
export const isCustomVersion = (v: string | null | undefined): boolean => !!v && v.startsWith(CUSTOM_PREFIX)
/** A standard agreement saved by an admin, instead of the one in the code. */
export const STANDARD_PREFIX = 'std-'
/** The signed text is in the database, not in the code. */
export const isStoredVersion = (v: string | null | undefined): boolean => isCustomVersion(v) || (!!v && v.startsWith(STANDARD_PREFIX))

/** The standard agreement in the editable shape. */
export function standardContract(): ContractPair {
  const one = (l: AgreementLocale): ContractContent => {
    const a = getAgreement(l)
    return { title: a.title, intro: a.intro.map(copyBlock), sections: a.sections.map((s, i) => ({ heading: s.heading, blocks: s.blocks.map(copyBlock), origin: i })) }
  }
  return { en: one('en'), fr: one('fr') }
}
const copyBlock = (b: AgreementBlock): AgreementBlock => (b.kind === 'ul' ? { kind: 'ul', items: [...b.items] } : { kind: b.kind, text: b.text })

export class ContractError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

const LIMITS = { sections: 80, blocks: 120, text: 8000, items: 60, heading: 300 }
const text = (v: unknown, max: number, where: string): string => {
  if (typeof v !== 'string') throw new ContractError(`${where} must be text`)
  const s = v.replace(/\r\n?/g, '\n').trim()
  if (s.length > max) throw new ContractError(`${where} is too long (${s.length} characters, at most ${max})`)
  return s
}
export function cleanBlocks(v: unknown, where: string): AgreementBlock[] {
  if (!Array.isArray(v)) throw new ContractError(`${where} must be a list`)
  if (v.length > LIMITS.blocks) throw new ContractError(`${where} has too many paragraphs`)
  const out: AgreementBlock[] = []
  v.forEach((raw, i) => {
    const b = (raw ?? {}) as { kind?: unknown; text?: unknown; items?: unknown }
    if (b.kind === 'ul') {
      if (!Array.isArray(b.items) || b.items.length > LIMITS.items) throw new ContractError(`${where}, list ${i + 1} is not valid`)
      const items = b.items.map((it, j) => text(it, LIMITS.text, `${where}, list ${i + 1}, line ${j + 1}`)).filter(Boolean)
      if (items.length) out.push({ kind: 'ul', items })
    } else if (b.kind === 'p' || b.kind === 'h') {
      const t = text(b.text, LIMITS.text, `${where}, paragraph ${i + 1}`)
      // An emptied paragraph is a deleted paragraph.
      if (t) out.push({ kind: b.kind, text: t })
    } else throw new ContractError(`${where}, paragraph ${i + 1} has an unknown type`)
  })
  return out
}

/** One language of a contract, checked and in a fixed key order (so the same
 *  text always produces the same fingerprint). Throws ContractError. */
export function cleanContent(v: unknown, locale: AgreementLocale, std: AgreementContent = getAgreement(locale)): ContractContent {
  const c = (v ?? {}) as { title?: unknown; intro?: unknown; sections?: unknown }
  const L = locale.toUpperCase()
  const standardCount = std.sections.length
  if (!Array.isArray(c.sections)) throw new ContractError(`${L}: sections are missing`)
  if (c.sections.length < 1) throw new ContractError(`${L}: the contract has no sections left`)
  if (c.sections.length > LIMITS.sections) throw new ContractError(`${L}: too many sections`)
  const seen = new Set<number>()
  const sections = c.sections.map((raw, i) => {
    const s = (raw ?? {}) as { heading?: unknown; blocks?: unknown; origin?: unknown }
    const heading = text(s.heading, LIMITS.heading, `${L} section ${i + 1} title`)
    if (!heading) throw new ContractError(`${L}: section ${i + 1} needs a title`)
    const blocks = cleanBlocks(s.blocks, `${L} section "${heading.slice(0, 40)}"`)
    if (!blocks.length) throw new ContractError(`${L}: section "${heading.slice(0, 60)}" is empty. Remove the section or give it text.`)
    let origin: number | null = null
    if (typeof s.origin === 'number' && Number.isInteger(s.origin) && s.origin >= 0 && s.origin < standardCount && !seen.has(s.origin)) { origin = s.origin; seen.add(origin) }
    return { heading, blocks, origin }
  })
  return { title: text(c.title, LIMITS.heading, `${L} title`) || std.title, intro: cleanBlocks(c.intro, `${L} introduction`), sections }
}

export function cleanPair(v: unknown, std?: ContractPair): ContractPair {
  const p = (v ?? {}) as Partial<Record<AgreementLocale, unknown>>
  return { en: cleanContent(p.en, 'en', std?.en), fr: cleanContent(p.fr, 'fr', std?.fr) }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const sectionText = (s: AgreementSection) => ({ heading: s.heading, blocks: s.blocks })

export interface ContractChanges {
  /** Standard sections whose text differs (by standard index). */
  changed: number[]
  /** Standard sections that are gone. */
  removed: number[]
  /** Sections written for this partner (their position in the contract). */
  added: number[]
  intro: boolean
  /** Kept standard sections no longer in their standard order. */
  reordered: boolean
}
/** How one language of a contract differs from the standard text. */
export function changesIn(content: ContractContent, locale: AgreementLocale, std: AgreementContent = getAgreement(locale)): ContractChanges {
  const changed: number[] = [], added: number[] = []
  const kept: number[] = []
  content.sections.forEach((s, i) => {
    if (s.origin == null) { added.push(i); return }
    kept.push(s.origin)
    if (!same(sectionText(s), sectionText(std.sections[s.origin]))) changed.push(s.origin)
  })
  const removed = std.sections.map((_, i) => i).filter((i) => !kept.includes(i))
  return { changed: changed.sort((a, b) => a - b), removed, added, intro: !same(content.intro, std.intro) || content.title !== std.title,
    reordered: kept.some((o, i) => i > 0 && o < kept[i - 1]) }
}
export const hasChanges = (c: ContractChanges) => c.changed.length + c.removed.length + c.added.length > 0 || c.intro || c.reordered
export const isStandardPair = (p: ContractPair, std?: ContractPair) => CONTRACT_LOCALES.every((l) => !hasChanges(changesIn(p[l], l, std?.[l])))

/** Standard sections touched in one language and left alone in the other, and
 *  whether the number of added sections differs: the cases where the English
 *  and French contracts no longer say the same thing. */
export function languageGaps(p: ContractPair, std?: ContractPair): { onlyEn: number[]; onlyFr: number[]; addedDiffers: boolean; introDiffers: boolean } {
  const en = changesIn(p.en, 'en', std?.en), fr = changesIn(p.fr, 'fr', std?.fr)
  const touched = (c: ContractChanges) => new Set([...c.changed, ...c.removed])
  const te = touched(en), tf = touched(fr)
  return { onlyEn: [...te].filter((i) => !tf.has(i)).sort((a, b) => a - b), onlyFr: [...tf].filter((i) => !te.has(i)).sort((a, b) => a - b),
    addedDiffers: en.added.length !== fr.added.length, introDiffers: en.intro !== fr.intro }
}

/** A copy saved against v2.0 points at the standard sections by position, and
 *  12A moved every later one down by one. Same text, corrected pointers. */
export function rebased(pair: ContractPair, baseVersion: string): ContractPair {
  if (baseVersion !== AGREEMENT_V20) return pair
  const one = (c: ContractContent): ContractContent => ({ ...c, sections: c.sections.map((s) => ({ ...s, origin: s.origin == null ? (/^12A\./.test(s.heading) ? SECTION_12A : null) : s.origin >= SECTION_12A ? s.origin + 1 : s.origin })) })
  return { en: one(pair.en), fr: one(pair.fr) }
}

/** A copy saved against one standard text, pointed at another: each section
 *  follows the one it came from, by its place in the site's own text or, for a
 *  section an admin added to the standard, by its title. The words stay. */
export function repointed(pair: ContractPair, from: ContractPair, to: ContractPair): ContractPair {
  const one = (l: AgreementLocale): ContractContent => ({ ...pair[l], sections: pair[l].sections.map((s) => {
    const was = s.origin == null ? null : from[l].sections[s.origin]
    if (!was) return { ...s, origin: null }
    const at = to[l].sections.findIndex((x) => (was.origin != null ? x.origin === was.origin : x.origin == null && x.heading === was.heading))
    return { ...s, origin: at < 0 ? null : at }
  }) })
  return { en: one('en'), fr: one('fr') }
}

type Side = { title?: unknown; paragraphs?: unknown }
/** One change to a contract, section by section, in both languages: what the
 *  connector's contract tools do. `n` counts from 1; "add" goes after `n`. */
export function editSections(pair: ContractPair, a: { action?: unknown; section?: unknown; en?: unknown; fr?: unknown }): ContractPair {
  const next = JSON.parse(JSON.stringify(pair)) as ContractPair
  const n = typeof a.section === 'number' ? a.section : -1, count = next.en.sections.length
  if (next.fr.sections.length !== count) throw new ContractError('the English and French texts no longer have the same sections')
  const side = (v: unknown, lang: string) => {
    const x = (v ?? {}) as Side, title = String(x.title ?? '').trim().slice(0, 200)
    if (!title || !Array.isArray(x.paragraphs) || !x.paragraphs.length) throw new ContractError(`give ${lang}: { title, paragraphs }`)
    return { heading: title, blocks: blocksFrom(x.paragraphs) }
  }
  if (a.action === 'add') {
    if (n < 0 || n > count) throw new ContractError(`section must be 0 to ${count} (the new section goes after it)`)
    for (const l of CONTRACT_LOCALES) next[l].sections.splice(n, 0, { ...side(a[l], l), origin: null })
    return next
  }
  if (a.action !== 'replace' && a.action !== 'remove') throw new ContractError('action must be replace, add, remove or reset')
  if (n < 1 || n > count) throw new ContractError(`section must be 1 to ${count}`)
  for (const l of CONTRACT_LOCALES) {
    if (a.action === 'remove') next[l].sections.splice(n - 1, 1)
    else next[l].sections[n - 1] = { ...side(a[l], l), origin: next[l].sections[n - 1].origin }
  }
  return next
}
/** A string is a paragraph ("## " in front: a sub-heading), a list of strings a bullet list. */
export const blocksFrom = (paragraphs: unknown[]): AgreementBlock[] => paragraphs.map((b) => {
  if (Array.isArray(b)) return { kind: 'ul', items: b.map(String) }
  const t = String(b)
  return t.startsWith('## ') ? { kind: 'h', text: t.slice(3) } : { kind: 'p', text: t }
})

export { AGREEMENT_VERSION }
