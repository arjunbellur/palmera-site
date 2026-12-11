'use client'
// Handpicked for You: one listing per area and category, with optional
// dates (a paid placement). (Server side: src/lib/curation.ts.)
import { useEffect, useMemo, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { MAIN_CATEGORIES, type MainCategoryId } from '@/lib/categories'
import type { Experience } from '@/lib/schema'
import type { HandpickedByCity } from '@/lib/curation'
import { Segmented, fieldStyle } from '@/components/partner/ui'

const f: React.CSSProperties = { ...fieldStyle, minHeight: '36px', padding: '7px 10px', fontSize: '12.5px' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }

export default function HandpickedPanel({ experiences }: { experiences: Experience[] }) {
  const [areas, setAreas] = useState<{ id: string; name: string }[]>([])
  const [byCity, setByCity] = useState<HandpickedByCity>({})
  const [area, setArea] = useState('all')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    adminApi<{ areas: { id: string; name: string }[]; byCity: HandpickedByCity }>('GET', '/api/admin/curation')
      .then((r) => { setAreas(r.areas); setByCity(r.byCity) }).catch((e) => setError((e as Error).message))
  }, [])
  const live = useMemo(() => experiences.filter((e) => e.status === 'published'), [experiences])
  if (!areas.length) return error ? <p style={{ ...faint, color: 'var(--pf-alert)' }}>{error}</p> : null

  const save = async (category: MainCategoryId, patch: { experienceId?: string | null; from?: string | null; until?: string | null }) => {
    const cur = byCity[area]?.[category]
    const next = { experienceId: patch.experienceId === undefined ? cur?.experienceId ?? null : patch.experienceId, from: patch.from === undefined ? cur?.from ?? null : patch.from, until: patch.until === undefined ? cur?.until ?? null : patch.until }
    setBusy(category); setError('')
    try {
      const r = await adminApi<{ slot: HandpickedByCity[string][MainCategoryId] | null }>('POST', '/api/admin/curation', { city: area, category, ...next })
      setByCity((b) => { const a = { ...(b[area] || {}) }; if (r.slot) a[category] = r.slot; else delete a[category]; return { ...b, [area]: a } })
    } catch (e) { setError((e as Error).message) }
    setBusy('')
  }

  return (
    <section className="pf-glass" style={{ borderRadius: '18px', padding: '20px 22px', marginBottom: '26px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', marginBottom: '14px' }}>
        <h2 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-text)', fontSize: '17px', fontWeight: 600, margin: 0 }}>Handpicked for You</h2>
        <Segmented label="Area" value={area} onChange={setArea} options={areas.map((a) => ({ id: a.id, label: a.name }))} />
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '0 0 10px' }}>{error}</p>}
      {MAIN_CATEGORIES.map((c, i) => {
        const slot = byCity[area]?.[c.id]
        const options = live.filter((e) => e.mainCategory === c.id && (area === 'all' || (e.city || '').toLowerCase() === area))
        const gone = !!slot && !options.some((e) => e.id === slot.experienceId)
        return (
          <div key={c.id} style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', padding: '10px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', opacity: busy === c.id ? 0.6 : 1 }}>
            <span style={{ flex: '0 0 9.5rem', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>{c.en}</span>
            <select aria-label={`Handpicked ${c.en}`} value={gone ? '' : slot?.experienceId || ''} disabled={!!busy || !options.length} onChange={(e) => save(c.id, { experienceId: e.target.value || null })} style={{ ...f, flex: '2 1 14rem' }}>
              <option value="">{options.length ? 'None' : 'No live listings'}</option>
              {options.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
            </select>
            {slot && !gone && (['from', 'until'] as const).map((k) => (
              <label key={k} style={{ ...faint, display: 'flex', alignItems: 'center', gap: '6px' }}>{k === 'from' ? 'From' : 'Until'}
                <input type="date" value={slot[k] || ''} disabled={!!busy} onChange={(e) => save(c.id, { [k]: e.target.value || null })} style={{ ...f, colorScheme: 'dark', width: '9.5rem' }} />
              </label>
            ))}
            {gone && <span style={{ ...faint, color: 'var(--pf-alert)' }}>The pick is no longer live</span>}
          </div>
        )
      })}
    </section>
  )
}
