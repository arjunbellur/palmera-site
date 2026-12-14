'use client'
// Handpicked for You: Palmera's own picks for an area, in the order members
// see them. Several per category are fine; each can run between two dates (a
// paid placement). (Server side: src/lib/curation.ts.)
import { useEffect, useMemo, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { MAIN_CATEGORIES } from '@/lib/categories'
import type { Experience } from '@/lib/schema'
import type { HandpickedPicks, HandpickedPick } from '@/lib/curation'
import { Segmented, Chip, GhostButton, fieldStyle } from '@/components/partner/ui'
import { ChevronUp, ChevronDown } from 'lucide-react'

const f: React.CSSProperties = { ...fieldStyle, minHeight: '36px', padding: '7px 10px', fontSize: '12.5px' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const arrow: React.CSSProperties = { width: '32px', height: '32px', borderRadius: '9px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-gold)', cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }
const CAT = new Map<string, string>(MAIN_CATEGORIES.map((c) => [c.id, c.en]))
type Row = { experienceId: string; from: string | null; until: string | null; category?: string }

export default function HandpickedPanel({ experiences }: { experiences: Experience[] }) {
  const [areas, setAreas] = useState<{ id: string; name: string }[]>([])
  const [picks, setPicks] = useState<HandpickedPicks>({})
  const [area, setArea] = useState('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    adminApi<{ areas: { id: string; name: string }[]; picks: HandpickedPicks }>('GET', '/api/admin/curation')
      .then((r) => { setAreas(r.areas); setPicks(r.picks) }).catch((e) => setError((e as Error).message))
  }, [])
  const live = useMemo(() => experiences.filter((e) => e.status === 'published'), [experiences])
  const byId = useMemo(() => new Map(live.map((e) => [e.id!, e])), [live])
  if (!areas.length) return error ? <p style={{ ...faint, color: 'var(--pf-alert)' }}>{error}</p> : null

  const list: Row[] = picks[area] ?? []
  const inArea = live.filter((e) => area === 'all' || (e.city || '').toLowerCase() === area)
  const canAdd = inArea.filter((e) => !list.some((p) => p.experienceId === e.id))

  // Every change saves the whole ordered list for this area.
  const save = async (next: Row[]) => {
    const before = picks
    setPicks((p) => ({ ...p, [area]: next as HandpickedPick[] })); setBusy(true); setError('')
    try {
      // A pick whose listing is no longer live is dropped on save (the server refuses it).
      const r = await adminApi<{ picks: HandpickedPick[] }>('POST', '/api/admin/curation', { city: area, picks: next.filter((p) => byId.has(p.experienceId)).map(({ experienceId, from, until }) => ({ experienceId, from, until })) })
      setPicks((p) => ({ ...p, [area]: r.picks }))
    } catch (e) { setPicks(before); setError((e as Error).message) }
    setBusy(false)
  }
  const move = (i: number, d: -1 | 1) => { const n = list.slice(); const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; void save(n) }

  return (
    <section className="pf-glass" style={{ borderRadius: '18px', padding: '20px 22px', marginBottom: '26px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', marginBottom: '14px' }}>
        <h2 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-text)', fontSize: '17px', fontWeight: 600, margin: 0 }}>Handpicked for You</h2>
        <Segmented label="Area" value={area} onChange={setArea} options={areas.map((a) => ({ id: a.id, label: a.name }))} />
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '0 0 10px' }}>{error}</p>}

      {list.length === 0 && <p style={{ ...faint, margin: '0 0 12px' }}>No picks for this area yet.</p>}
      {list.map((p, i) => {
        const e = byId.get(p.experienceId)
        return (
          <div key={p.experienceId} style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', padding: '10px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', opacity: busy ? 0.6 : 1 }}>
            <span style={{ flex: '0 0 1.6rem', fontFamily: 'var(--font-display)', fontSize: '15px', color: 'var(--pf-gold)' }}>{i + 1}</span>
            <span style={{ flex: '2 1 13rem', minWidth: 0, fontFamily: 'var(--font-serif)', fontSize: '14px', color: e ? 'var(--pf-text)' : 'var(--pf-alert)' }}>{e ? e.title : 'This listing is no longer live'}</span>
            <Chip tone="neutral">{CAT.get(e?.mainCategory || p.category || '') ?? '—'}</Chip>
            {(['from', 'until'] as const).map((k) => (
              <label key={k} style={{ ...faint, display: 'flex', alignItems: 'center', gap: '6px' }}>{k === 'from' ? 'From' : 'Until'}
                <input type="date" value={p[k] || ''} disabled={busy || !e} onChange={(ev) => save(list.map((x, n) => n === i ? { ...x, [k]: ev.target.value || null } : x))} style={{ ...f, colorScheme: 'dark', width: '9.5rem' }} />
              </label>
            ))}
            <span style={{ display: 'flex', gap: '6px' }}>
              <button type="button" aria-label={`Move ${e?.title ?? 'pick'} up`} disabled={busy || i === 0} onClick={() => move(i, -1)} style={{ ...arrow, opacity: i === 0 ? 0.35 : 1 }}><ChevronUp size={15} strokeWidth={1.75} /></button>
              <button type="button" aria-label={`Move ${e?.title ?? 'pick'} down`} disabled={busy || i === list.length - 1} onClick={() => move(i, 1)} style={{ ...arrow, opacity: i === list.length - 1 ? 0.35 : 1 }}><ChevronDown size={15} strokeWidth={1.75} /></button>
            </span>
            <GhostButton tone="alert" disabled={busy} onClick={() => save(list.filter((_, n) => n !== i))}>Remove</GhostButton>
          </div>
        )
      })}

      <select aria-label="Add a listing to Handpicked" value="" disabled={busy || !canAdd.length}
        onChange={(ev) => { if (ev.target.value) void save([...list, { experienceId: ev.target.value, from: null, until: null }]) }}
        style={{ ...f, marginTop: '12px', maxWidth: '26rem' }}>
        <option value="">{canAdd.length ? '+ Add a listing' : 'No other live listings in this area'}</option>
        {MAIN_CATEGORIES.map((c) => {
          const opts = canAdd.filter((e) => e.mainCategory === c.id)
          return opts.length ? <optgroup key={c.id} label={c.en}>{opts.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</optgroup> : null
        })}
      </select>
    </section>
  )
}
