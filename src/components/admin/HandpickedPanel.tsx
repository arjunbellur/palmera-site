'use client'
// Handpicked for You: Palmera's own picks for an area, in the order members
// see them. Several per category are fine; each can run between two dates (a
// paid placement). (Server side: src/lib/curation.ts.)
import { useEffect, useMemo, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { MAIN_CATEGORIES } from '@/lib/categories'
import type { Experience } from '@/lib/schema'
import type { HandpickedPicks, HandpickedPick } from '@/lib/curation'
import { Segmented, fieldStyle } from '@/components/partner/ui'
import { inApp } from '@/lib/listing-window'
import SpotList, { type Spot } from './SpotList'

const f: React.CSSProperties = { ...fieldStyle, minHeight: '36px', padding: '7px 10px', fontSize: '12.5px' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const CAT = new Map<string, string>(MAIN_CATEGORIES.map((c) => [c.id, c.en]))
type Row = Spot & { experienceId: string; category?: string }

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
  const live = useMemo(() => experiences.filter((e) => e.status === 'published' && inApp(e)), [experiences])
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
      const r = await adminApi<{ picks: HandpickedPick[] }>('POST', '/api/admin/curation', { city: area, picks: next.filter((p) => byId.has(p.experienceId)).map(({ experienceId, from, until, note }) => ({ experienceId, from, until, note })) })
      setPicks((p) => ({ ...p, [area]: r.picks }))
    } catch (e) { setPicks(before); setError((e as Error).message) }
    setBusy(false)
  }

  return (
    <section className="pf-glass" style={{ borderRadius: '18px', padding: '20px 22px', marginBottom: '26px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', marginBottom: '14px' }}>
        <h2 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-text)', fontSize: '17px', fontWeight: 600, margin: 0 }}>Handpicked for You</h2>
        <Segmented label="Area" value={area} onChange={setArea} options={areas.map((a) => ({ id: a.id, label: a.name }))} />
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '0 0 10px' }}>{error}</p>}

      {list.length === 0 && <p style={{ ...faint, margin: '0 0 12px' }}>No picks for this area yet.</p>}
      <SpotList<Row> rows={list} id={(p) => p.experienceId} title={(p) => byId.get(p.experienceId)?.title ?? null} chip={(p) => CAT.get(byId.get(p.experienceId)?.mainCategory || p.category || '') ?? null} busy={busy} onChange={save} />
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
