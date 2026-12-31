'use client'
// Admin: one partner's own copy of the Partnership Agreement (Eric, Dec 6:
// "edit each contract individually"). Shows whether this partner gets the
// standard text or an edited one, and edits it section by section, in English
// and French, until the partner signs. Everything here is on the page and
// labelled: no menus, no drawers.
// (Server side: src/lib/partner-contract.ts, through /api/admin/contracts.)
import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { adminApi } from '@/lib/admin-client'
import { PrimaryButton, GhostButton, Chip, card, fieldStyle, fieldLabel } from '@/components/partner/ui'
import { SectionHeading, DangerButton } from '@/app/admin/ui'
import type { AgreementBlock, AgreementContent, AgreementLocale } from '@/lib/partner-agreement'
import { CONTRACT_LOCALES, changesIn, hasChanges, isCustomVersion, isStandardPair, languageGaps, type ContractContent, type ContractPair, type ContractSection } from '@/lib/contract-shape'
import type { ContractState } from '@/lib/partner-contract'
const AgreementDocument = dynamic(() => import('@/components/dashboard/AgreementDocument'), { ssr: false })

const LANG: Record<AgreementLocale, string> = { en: 'English', fr: 'French' }
const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)', lineHeight: 1.6, margin: '0 0 12px' }
const note: React.CSSProperties = { ...small, background: 'var(--pf-gold-soft, rgba(190,154,86,0.10))', border: '1px solid var(--pf-border)', borderRadius: '10px', padding: '10px 14px' }
const area: React.CSSProperties = { ...fieldStyle, fontFamily: 'var(--font-serif)', fontSize: '14px', lineHeight: 1.6, resize: 'vertical' }
const linkBtn: React.CSSProperties = { background: 'transparent', border: '1px solid var(--pf-border)', borderRadius: '8px', color: 'var(--pf-muted)', fontFamily: 'var(--font-sans)', fontSize: '12px', padding: '6px 10px', cursor: 'pointer' }
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const rowsFor = (t: string) => Math.min(18, Math.max(2, Math.ceil(t.length / 95) + (t.match(/\n/g)?.length ?? 0)))
const clone = (p: ContractPair): ContractPair => JSON.parse(JSON.stringify(p))

/** "6. PAYMENTS, COMMISSION & PAYOUTS" for a standard section, in a language. */
const stdName = (std: AgreementContent, origin: number) => std.sections[origin]?.heading ?? `Section ${origin + 1}`

function summary(c: ContractContent, l: AgreementLocale, std: AgreementContent): string[] {
  const ch = changesIn(c, l, std)
  const out: string[] = []
  if (ch.intro) out.push('Introduction changed')
  ch.changed.forEach((o) => out.push(`Changed: ${stdName(std, o)}`))
  ch.removed.forEach((o) => out.push(`Removed: ${stdName(std, o)}`))
  ch.added.forEach((i) => out.push(`Added: ${c.sections[i].heading}`))
  if (ch.reordered) out.push('Sections reordered')
  return out
}

/** Paragraph-by-paragraph editor for the introduction or one section. */
function BlocksEditor({ blocks, onChange, idPrefix }: { blocks: AgreementBlock[]; onChange: (next: AgreementBlock[]) => void; idPrefix: string }) {
  const set = (i: number, b: AgreementBlock) => onChange(blocks.map((x, j) => (j === i ? b : x)))
  return (
    <div>
      {blocks.map((b, i) => {
        const id = `${idPrefix}-b${i}`
        const label = b.kind === 'ul' ? 'List (one line per item)' : b.kind === 'h' ? 'Sub-heading' : 'Paragraph'
        const value = b.kind === 'ul' ? b.items.join('\n') : b.text
        return (
          <div key={i} style={{ marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <label htmlFor={id} style={{ ...fieldLabel, margin: '0 0 4px' }}>{label}</label>
              <button type="button" style={{ ...linkBtn, padding: '3px 8px', marginBottom: '4px' }} onClick={() => onChange(blocks.filter((_, j) => j !== i))}>Remove this {b.kind === 'ul' ? 'list' : b.kind === 'h' ? 'sub-heading' : 'paragraph'}</button>
            </div>
            <textarea id={id} style={b.kind === 'h' ? { ...area, fontFamily: 'var(--font-sans)', fontWeight: 500 } : area} rows={b.kind === 'h' ? 1 : rowsFor(value)} value={value}
              onChange={(e) => set(i, b.kind === 'ul' ? { kind: 'ul', items: e.target.value.split('\n') } : { kind: b.kind, text: e.target.value })} />
          </div>
        )
      })}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button type="button" style={linkBtn} onClick={() => onChange([...blocks, { kind: 'p', text: '' }])}>+ Paragraph</button>
        <button type="button" style={linkBtn} onClick={() => onChange([...blocks, { kind: 'ul', items: [''] }])}>+ List</button>
        <button type="button" style={linkBtn} onClick={() => onChange([...blocks, { kind: 'h', text: '' }])}>+ Sub-heading</button>
      </div>
    </div>
  )
}

export default function ContractPanel({ providerId, onState }: {
  providerId: string
  /** Lets the page show the exact text that was signed. */
  onState?: (s: ContractState) => void
}) {
  const [state, setState] = useState<ContractState | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<ContractPair | null>(null)   // non-null while editing
  const [lang, setLang] = useState<AgreementLocale>('en')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [preview, setPreview] = useState<AgreementLocale | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null)

  const take = (s: ContractState) => { setState(s); onState?.(s) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    setState(undefined); setDraft(null); setError('')
    adminApi<ContractState>('GET', `/api/admin/contracts?uid=${encodeURIComponent(providerId)}`).then(take)
      .catch((e) => { setState(null); setError((e as Error).message) })
  }, [providerId])

  const current = state ? state.custom?.content ?? state.standard : null
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(current)
  // Leaving the page with unsaved contract text asks first.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (state === undefined) return <p style={small}>Loading this partner&apos;s contract…</p>
  if (state === null || !current) return <p role="alert" style={{ ...small, color: 'var(--pf-alert)' }}>{error || 'The contract could not be loaded.'}</p>

  const standard = state.standard
  const signed = state.signed
  const who = state.partnerName || 'this partner'

  // ── Signed: read only, and say why ──
  if (signed) {
    const custom = isCustomVersion(signed.versionId)
    return (
      <>
        <SectionHeading>Contract for this partner</SectionHeading>
        <div style={{ ...card, marginBottom: '22px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
            <Chip tone={custom ? 'gold' : 'neutral'}>{custom ? 'Edited for this partner' : 'Standard agreement'}</Chip>
            <Chip tone="green">Signed {day(signed.signedAt)}</Chip>
          </div>
          <p style={{ ...small, margin: 0 }}>
            {custom && !state.signedContent
              ? 'This partner signed a contract written for them, but its text could not be found. Do not rely on the standard text below; contact Arjun.'
              : `The text ${who} signed is shown below under "Agreement as signed". A signed contract cannot be changed here: a change after signature needs an amendment, below.`}
          </p>
        </div>
      </>
    )
  }

  const save = async () => {
    if (!draft) return
    setBusy(true); setError(''); setSaved(false)
    try {
      const r = await adminApi<{ custom: ContractState['custom'] }>('POST', '/api/admin/contracts', { action: 'save', uid: providerId, contract: draft })
      take({ ...state, custom: r.custom }); setDraft(null); setSaved(true)
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const reset = async () => {
    setBusy(true); setError(''); setSaved(false)
    try {
      await adminApi('POST', '/api/admin/contracts', { action: 'reset', uid: providerId })
      take({ ...state, custom: null }); setDraft(null); setConfirmReset(false)
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }

  // ── Not editing: what this partner will sign, and the actions ──
  if (!draft) {
    const isCustom = !!state.custom
    const gaps = isCustom ? languageGaps(current, standard) : null
    return (
      <>
        <SectionHeading>Contract for this partner</SectionHeading>
        <div style={{ ...card, marginBottom: '22px' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
            <Chip tone={isCustom ? 'gold' : 'neutral'}>{isCustom ? 'Edited for this partner' : `Standard agreement · ${state.standardVersion}`}</Chip>
            <Chip tone="neutral">Not signed yet</Chip>
          </div>
          <p style={small}>
            {isCustom
              ? `${who} will be asked to sign the edited text below instead of the standard agreement. Last saved ${day(state.custom!.updatedAt)}${state.custom!.updatedBy ? ` by ${state.custom!.updatedBy}` : ''}. One contract covers all of this partner's businesses.`
              : `${who} will be asked to sign the standard agreement. You can change the text for this partner only, until they sign. One contract covers all of this partner's businesses.`}
          </p>
          {isCustom && CONTRACT_LOCALES.map((l) => {
            const lines = summary(current[l], l, standard[l])
            return (
              <div key={l} style={{ marginBottom: '10px' }}>
                <p style={{ ...fieldLabel, margin: '0 0 4px' }}>{LANG[l]} text</p>
                {lines.length === 0
                  ? <p style={{ ...small, margin: 0 }}>Same as the standard agreement.</p>
                  : <ul style={{ margin: 0, paddingLeft: '18px' }}>{lines.map((x, i) => <li key={i} style={{ ...small, margin: 0 }}>{x}</li>)}</ul>}
              </div>
            )
          })}
          {gaps && (gaps.onlyEn.length > 0 || gaps.onlyFr.length > 0 || gaps.addedDiffers || gaps.introDiffers) && (
            <p role="alert" style={{ ...note, color: 'var(--pf-alert)' }}>
              The English and French texts no longer match.
              {gaps.onlyEn.length > 0 && ` Changed in English only: ${gaps.onlyEn.map((o) => stdName(standard.en, o)).join('; ')}.`}
              {gaps.onlyFr.length > 0 && ` Changed in French only: ${gaps.onlyFr.map((o) => stdName(standard.fr, o)).join('; ')}.`}
              {gaps.addedDiffers && ' The two languages do not have the same number of added sections.'}
              {gaps.introDiffers && ' The introduction was changed in one language only.'}
              {' '}A partner whose dashboard is in French signs the French text.
            </p>
          )}
          {saved && <p style={{ ...small, color: 'var(--pf-success)' }}>Saved. This is now the text {who} will sign.</p>}
          {error && <p role="alert" style={{ ...small, color: 'var(--pf-alert)' }}>{error}</p>}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <PrimaryButton onClick={() => { setDraft(clone(current)); setSaved(false); setError(''); setPreview(null) }}>Edit this partner&apos;s contract</PrimaryButton>
            <GhostButton onClick={() => setPreview(preview === 'en' ? null : 'en')}>{preview === 'en' ? 'Hide the English text' : 'Read the English text'}</GhostButton>
            <GhostButton onClick={() => setPreview(preview === 'fr' ? null : 'fr')}>{preview === 'fr' ? 'Hide the French text' : 'Read the French text'}</GhostButton>
            {isCustom && !confirmReset && <DangerButton onClick={() => setConfirmReset(true)}>Go back to the standard agreement</DangerButton>}
          </div>
          {confirmReset && (
            <div role="alertdialog" aria-label="Go back to the standard agreement" style={{ ...note, marginTop: '12px' }}>
              <p style={{ ...small, color: 'var(--pf-text)' }}>Discard the edited text? {who} will be asked to sign the standard agreement instead.</p>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <DangerButton solid disabled={busy} onClick={reset}>{busy ? 'Working…' : 'Yes, use the standard agreement'}</DangerButton>
                <GhostButton onClick={() => setConfirmReset(false)}>Keep the edited text</GhostButton>
              </div>
            </div>
          )}
        </div>
        {preview && (
          <div style={{ marginBottom: '22px' }}>
            <AgreementDocument content={current[preview]} locale={preview} maxHeight="26rem" />
          </div>
        )}
      </>
    )
  }

  // ── Editing ──
  const c = draft[lang]
  const std = standard[lang]
  const ch = changesIn(c, lang, std)
  const setContent = (next: ContractContent) => setDraft({ ...draft, [lang]: next })
  const setSection = (i: number, patch: Partial<ContractSection>) => setContent({ ...c, sections: c.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const move = (i: number, to: number) => {
    if (to < 0 || to >= c.sections.length) return
    const next = [...c.sections]; const [m] = next.splice(i, 1); next.splice(to, 0, m)
    setContent({ ...c, sections: next })
  }
  const putBack = (origin: number) => {
    // After the last kept standard section that comes before it.
    let at = 0
    c.sections.forEach((s, i) => { if (s.origin != null && s.origin < origin) at = i + 1 })
    const s = standard[lang].sections[origin]
    const next = [...c.sections]; next.splice(at, 0, JSON.parse(JSON.stringify(s)))
    setContent({ ...c, sections: next })
  }
  const counts = (l: AgreementLocale) => { const x = changesIn(draft[l], l, standard[l]); return x.changed.length + x.removed.length + x.added.length + (x.intro ? 1 : 0) }

  return (
    <>
      <SectionHeading>Editing the contract for {who}</SectionHeading>
      <p style={note}>
        These changes apply to this partner only. English and French are edited separately, and a partner whose dashboard is in French signs the French text, so make the same change in both.
        The text is a legal document: have a lawyer read anything you are unsure about.
        The commission that is actually charged is set under <strong>Admin controls</strong>, not by this text.
      </p>

      <div role="tablist" aria-label="Contract language" style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
        {CONTRACT_LOCALES.map((l) => (
          <button key={l} type="button" role="tab" aria-selected={lang === l} onClick={() => { setLang(l); setConfirmRemove(null) }}
            style={{ ...linkBtn, padding: '8px 14px', fontSize: '13px', color: lang === l ? 'var(--pf-gold)' : 'var(--pf-muted)', borderColor: lang === l ? 'var(--pf-gold)' : 'var(--pf-border)' }}>
            {LANG[l]} text · {counts(l) === 0 ? 'no changes' : `${counts(l)} change${counts(l) === 1 ? '' : 's'}`}
          </button>
        ))}
      </div>

      <div style={{ ...card, marginBottom: '14px' }}>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' }}>
          <strong style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>Introduction</strong>
          <Chip tone={ch.intro ? 'gold' : 'neutral'}>{ch.intro ? 'Changed' : 'Standard'}</Chip>
          {ch.intro && <button type="button" style={linkBtn} onClick={() => setContent({ ...c, title: std.title, intro: JSON.parse(JSON.stringify(std.intro)) })}>Restore the standard introduction</button>}
        </div>
        <BlocksEditor blocks={c.intro} onChange={(intro) => setContent({ ...c, intro })} idPrefix={`${lang}-intro`} />
      </div>

      {c.sections.map((s, i) => {
        const isAdded = s.origin == null
        const isChanged = !isAdded && ch.changed.includes(s.origin!)
        return (
          <div key={`${lang}-${i}`} style={{ ...card, marginBottom: '14px', borderColor: isAdded || isChanged ? 'var(--pf-gold)' : undefined }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' }}>
              <Chip tone={isAdded || isChanged ? 'gold' : 'neutral'}>{isAdded ? 'Added for this partner' : isChanged ? 'Changed' : 'Standard'}</Chip>
              {isChanged && <button type="button" style={linkBtn} onClick={() => setSection(i, JSON.parse(JSON.stringify(standard[lang].sections[s.origin!])))}>Restore the standard text</button>}
              <span style={{ flex: 1 }} />
              <button type="button" style={linkBtn} disabled={i === 0} onClick={() => move(i, i - 1)}>Move up</button>
              <button type="button" style={linkBtn} disabled={i === c.sections.length - 1} onClick={() => move(i, i + 1)}>Move down</button>
              {confirmRemove !== i && <button type="button" style={{ ...linkBtn, color: 'var(--pf-alert)' }} onClick={() => setConfirmRemove(i)}>Remove this section</button>}
            </div>
            {confirmRemove === i && (
              <div role="alertdialog" aria-label="Remove this section" style={{ ...note, display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ color: 'var(--pf-text)' }}>Remove &ldquo;{s.heading}&rdquo; from this partner&apos;s {LANG[lang]} contract?</span>
                <DangerButton solid onClick={() => { setContent({ ...c, sections: c.sections.filter((_, j) => j !== i) }); setConfirmRemove(null) }}>Yes, remove it</DangerButton>
                <GhostButton onClick={() => setConfirmRemove(null)}>Keep it</GhostButton>
              </div>
            )}
            <label htmlFor={`${lang}-s${i}-h`} style={{ ...fieldLabel, margin: '0 0 4px' }}>Section title</label>
            <input id={`${lang}-s${i}-h`} style={{ ...fieldStyle, fontWeight: 500, marginBottom: '10px' }} value={s.heading} onChange={(e) => setSection(i, { heading: e.target.value })} />
            <BlocksEditor blocks={s.blocks} onChange={(blocks) => setSection(i, { blocks })} idPrefix={`${lang}-s${i}`} />
          </div>
        )
      })}

      {ch.removed.length > 0 && (
        <div style={{ ...card, marginBottom: '14px' }}>
          <strong style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>Removed from this partner&apos;s {LANG[lang]} contract</strong>
          {ch.removed.map((o) => (
            <div key={o} style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginTop: '8px' }}>
              <span style={{ ...small, margin: 0 }}>{stdName(std, o)}</span>
              <button type="button" style={linkBtn} onClick={() => putBack(o)}>Put it back</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginBottom: '18px' }}>
        <button type="button" style={{ ...linkBtn, padding: '8px 14px', fontSize: '13px' }}
          onClick={() => setContent({ ...c, sections: [...c.sections, { heading: lang === 'fr' ? 'CONDITIONS PARTICULIÈRES' : 'SPECIAL TERMS', blocks: [{ kind: 'p', text: '' }], origin: null }] })}>
          + Add a section for this partner
        </button>
      </div>

      {/* Stays in view while scrolling a long contract. */}
      <div style={{ position: 'sticky', bottom: 0, zIndex: 2, background: 'var(--pf-bg)', border: '1px solid var(--pf-border)', borderRadius: '14px', padding: '12px 16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '22px' }}>
        <PrimaryButton disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save this partner’s contract'}</PrimaryButton>
        <GhostButton onClick={() => { if (!dirty || window.confirm('Discard the changes you have not saved?')) { setDraft(null); setError('') } }}>{dirty ? 'Discard changes' : 'Close'}</GhostButton>
        <span style={{ ...small, margin: 0 }}>
          {!dirty ? 'No changes yet.' : isStandardPair(draft, standard) ? 'This is the standard agreement again: saving goes back to it.' : hasChanges(changesIn(draft.en, 'en', standard.en)) !== hasChanges(changesIn(draft.fr, 'fr', standard.fr)) ? 'Only one language has changes.' : 'Unsaved changes.'}
        </span>
        {error && <span role="alert" style={{ ...small, margin: 0, color: 'var(--pf-alert)' }}>{error}</span>}
      </div>
    </>
  )
}
