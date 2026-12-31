'use client'
// Featured tonight: the hero at the top of the app, one at a time per area.
// Several can be booked with dates; the first one booked for today shows, and
// with none the app picks its own. The tiles show what members see now; click
// one to change its list. (Server: src/lib/curation.ts.)
import { useEffect, useMemo, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import type { Experience } from '@/lib/schema'
import { inApp } from '@/lib/listing-window'
import { Chip } from '@/components/partner/ui'
import { Sparkles, ImageOff } from 'lucide-react'
import SpotList, { spotField, spotFaint, type Spot } from './SpotList'

type Row = Spot & { experienceId: string }
const API = '/api/admin/curation'
export default function FeaturedPanel({ experiences }: { experiences: Experience[] }) {
  const [areas, setAreas] = useState<{ id: string; name: string }[]>([])
  const [picks, setPicks] = useState<Record<string, Row[]>>({})
  const [now, setNow] = useState<Record<string, string>>({})
  const [area, setArea] = useState('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    adminApi<{ areas: { id: string; name: string }[]; picks: Record<string, Row[]>; now: Record<string, string> }>('GET', `${API}?list=featured`)
      .then((r) => { setAreas(r.areas); setPicks(r.picks); setNow(r.now) }).catch((e) => setError((e as Error).message))
  }, [])
  const live = useMemo(() => experiences.filter((e) => e.status === 'published' && inApp(e)), [experiences])
  const byId = useMemo(() => new Map(live.map((e) => [e.id!, e])), [live])
  const inArea = (id: string) => live.filter((e) => id === 'all' || (e.city || '').toLowerCase() === id)
  if (!areas.length) return error ? <p role="alert" style={{ ...spotFaint, color: 'var(--pf-alert)' }}>{error}</p> : null

  const list = picks[area] ?? [], canAdd = inArea(area).filter((e) => !list.some((p) => p.experienceId === e.id))
  const save = async (next: Row[]) => {
    const before = picks
    setPicks((p) => ({ ...p, [area]: next })); setBusy(true); setError('')
    try {
      const r = await adminApi<{ showing: string | null; picks: Row[] }>('POST', API, { list: 'featured', city: area, picks: next.filter((p) => byId.has(p.experienceId)).map(({ experienceId, from, until, note }) => ({ experienceId, from, until, note })) })
      setPicks((p) => ({ ...p, [area]: r.picks }))
      setNow((n) => { const m = { ...n }; if (r.showing) m[area] = r.showing; else delete m[area]; return m })
    } catch (e) { setPicks(before); setError((e as Error).message) }
    setBusy(false)
  }
  const ordered = [...areas].sort((a, b) => Number(inArea(b.id).length > 0) - Number(inArea(a.id).length > 0))

  return (
    <section className="pf-glass-gold" style={{ borderRadius: '18px', padding: '20px 22px 18px', marginBottom: '26px' }}>
      <h2 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.375rem', fontWeight: 400, letterSpacing: '0.03em', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <Sparkles size={18} strokeWidth={1.75} style={{ color: 'var(--pf-gold)' }} /> Featured tonight
      </h2>
      {error && <p role="alert" style={{ ...spotFaint, color: 'var(--pf-alert)', margin: '0 0 12px' }}>{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 13rem), 1fr))', gap: '12px', marginBottom: '12px' }}>
        {ordered.map((c) => {
          const chosen = now[c.id] ? byId.get(now[c.id]) : undefined, on = c.id === area, none = inArea(c.id).length === 0
          return (
            <button key={c.id} type="button" aria-pressed={on} onClick={() => setArea(c.id)} style={{ borderRadius: '14px', border: `1px solid ${on ? 'var(--pf-gold)' : 'var(--pf-border)'}`, background: 'var(--pf-card-solid)', overflow: 'hidden', opacity: none ? 0.55 : 1, padding: 0, textAlign: 'left', cursor: 'pointer' }}>
              <span style={{ display: 'grid', placeItems: 'center', position: 'relative', aspectRatio: '16 / 7', background: chosen?.img ? `center/cover no-repeat url(${chosen.img})` : 'var(--pf-card)' }}>
                {!chosen && <span style={{ ...spotFaint, display: 'flex', alignItems: 'center', gap: '6px' }}><ImageOff size={13} strokeWidth={1.75} /> {none ? 'No live listings' : 'App decides'}</span>}
                {chosen && <span style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(10,14,24,0.85), rgba(10,14,24,0) 60%)' }} />}
                {chosen && <span style={{ position: 'absolute', left: '10px', right: '10px', bottom: '8px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontFamily: 'var(--font-serif)', fontSize: '13.5px', color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{chosen.title}</span><Chip tone="green">● Live</Chip>
                </span>}
              </span>
              <span style={{ display: 'block', padding: '9px 12px', fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>{c.name}</span>
            </button>
          )
        })}
      </div>
      <SpotList<Row> rows={list} id={(p) => p.experienceId} title={(p) => byId.get(p.experienceId)?.title ?? null} chip={(p) => (now[area] === p.experienceId ? 'Showing now' : null)} busy={busy} onChange={save} />
      <select aria-label={`Add a listing to Featured in ${areas.find((a) => a.id === area)?.name ?? area}`} value="" disabled={busy || !canAdd.length} onChange={(ev) => { if (ev.target.value) void save([...list, { experienceId: ev.target.value, from: null, until: null }]) }} style={{ ...spotField, marginTop: '12px', maxWidth: '26rem' }}>
        <option value="">{canAdd.length ? '+ Add a listing' : 'No other live listings in this area'}</option>
        {canAdd.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
      </select>
    </section>
  )
}
