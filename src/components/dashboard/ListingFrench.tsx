'use client'
// The French version of a listing's texts, next to the originals. Empty =
// filled automatically after the save; anything typed here is kept.
import { useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { frenchRows, toTranslate, type FrenchBy, type FrenchGroup, type FrenchKey } from '@/lib/listing-french'
import type { Experience } from '@/lib/schema'

const STR = {
  fr: { title: 'En français', translate: 'Traduire', busy: 'Traduction…', auto: 'Automatique' },
  en: { title: 'In French', translate: 'Translate', busy: 'Translating…', auto: 'Automatic' },
}
const font: React.CSSProperties = { fontFamily: 'var(--font-sans)' }
const box: React.CSSProperties = { ...font, width: '100%', boxSizing: 'border-box', background: 'var(--db-bg-input)', border: '1px solid var(--db-border-subtle)', borderRadius: '0.375rem', padding: '0.5rem 0.75rem', color: 'var(--db-text)', fontSize: '0.875rem', resize: 'vertical' }

export default function ListingFrench({ form, groups, locale, onChange }: {
  form: Partial<Experience>; groups: FrenchGroup[]; locale: 'fr' | 'en'
  onChange: (key: FrenchKey, value: string, by: FrenchBy) => void
}) {
  const S = STR[locale]
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rows = frenchRows(form, groups)
  const open = toTranslate(rows)
  if (!rows.length) return null

  const translate = async () => {
    setBusy(true); setError('')
    try {
      // One line = one text, so a list comes back with the same lines.
      const texts = open.flatMap((r) => r.source.split('\n'))
      const out: string[] = []
      for (let i = 0; i < texts.length; i += 40) out.push(...(await adminApi<{ texts: string[] }>('POST', '/api/translate', { texts: texts.slice(i, i + 40), to: 'fr' })).texts)
      let at = 0
      for (const r of open) { const n = r.source.split('\n').length; onChange(r.key, out.slice(at, at + n).join('\n'), 'machine'); at += n }
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }

  return (
    <section aria-label={S.title} style={{ marginTop: '1.75rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
        <h3 style={{ ...font, fontSize: '0.9375rem', fontWeight: 600, color: 'var(--db-text)', margin: 0 }}>{S.title}</h3>
        <button type="button" onClick={translate} disabled={busy || !open.length}
          style={{ ...font, minHeight: '40px', padding: '0 0.25rem', background: 'transparent', border: 'none', color: 'var(--db-gold)', fontSize: '0.8125rem', cursor: 'pointer', opacity: busy || !open.length ? 0.5 : 1 }}>{busy ? S.busy : S.translate}</button>
      </div>
      {error && <p role="alert" style={{ ...font, margin: '0 0 0.5rem', fontSize: '0.75rem', color: 'var(--db-alert)' }}>{error}</p>}
      <div style={{ display: 'grid', gap: '0.75rem' }}>
        {rows.map((r) => (
          <label key={r.key} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))', gap: '0.25rem 1rem', alignItems: 'center' }}>
            <span style={{ ...font, fontSize: '0.8125rem', lineHeight: 1.4, color: 'var(--db-text-muted)', whiteSpace: 'pre-line' }}>{r.source}</span>
            {r.long
              ? <textarea rows={Math.min(5, Math.max(1, r.source.split('\n').length))} lang="fr" disabled={busy} style={box} placeholder={S.auto} value={r.value} onChange={(e) => onChange(r.key, e.target.value, 'hand')} />
              : <input lang="fr" disabled={busy} style={box} placeholder={S.auto} value={r.value} onChange={(e) => onChange(r.key, e.target.value, 'hand')} />}
          </label>
        ))}
      </div>
    </section>
  )
}
