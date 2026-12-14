'use client'
// The order of any list members see: Trending, a category in an area, or a
// business's own page. Shows the list as it stands (pinned order first, then
// the default: dated events soonest first, then everyday listings) and lets
// the admin move rows. (Rules of the order: src/lib/listing-order.ts.)
import { useEffect, useMemo, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { MAIN_CATEGORIES } from '@/lib/categories'
import type { Experience } from '@/lib/schema'
import { orderKey, inList, effectiveOrder, eventStart, type OrderList } from '@/lib/listing-order'
import { Segmented, Chip, GhostButton, fieldStyle } from '@/components/partner/ui'
import { ChevronUp, ChevronDown, ChevronsUp } from 'lucide-react'

const f: React.CSSProperties = { ...fieldStyle, minHeight: '36px', padding: '7px 10px', fontSize: '12.5px', width: 'auto' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const arrow: React.CSSProperties = { width: '32px', height: '32px', borderRadius: '9px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-gold)', cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }
const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Dakar' })

export default function OrderPanel({ experiences }: { experiences: Experience[] }) {
  const [areas, setAreas] = useState<{ id: string; name: string }[]>([])
  const [lists, setLists] = useState<Record<string, string[]>>({})
  const [list, setList] = useState<OrderList>('trending')
  const [area, setArea] = useState('all')
  const [category, setCategory] = useState<string>(MAIN_CATEGORIES[0].id)
  const [companyId, setCompanyId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    adminApi<{ areas: { id: string; name: string }[]; lists: Record<string, string[]> }>('GET', '/api/admin/curation')
      .then((r) => { setAreas(r.areas); setLists(r.lists ?? {}) }).catch((e) => setError((e as Error).message))
  }, [])
  const companies = useMemo(() => {
    const m = new Map<string, string>()
    experiences.forEach((e) => { if (e.status === 'published' && e.companyId) m.set(e.companyId, e.provider || 'Business') })
    return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [experiences])
  useEffect(() => { if (!companyId && companies.length) setCompanyId(companies[0].id) }, [companies, companyId])
  if (!areas.length) return error ? <p style={{ ...faint, color: 'var(--pf-alert)' }}>{error}</p> : null

  const key = orderKey({ list, area, category, companyId })
  const pinned = lists[key]
  const rows = effectiveOrder(inList(experiences, key), pinned)
  const pinnedSet = new Set(pinned ?? [])

  const save = async (ids: string[]) => {
    const before = lists
    setLists((l) => { const n = { ...l }; if (ids.length) n[key] = ids; else delete n[key]; return n }); setBusy(true); setError('')
    try { await adminApi('POST', '/api/admin/curation', { orderKey: key, ids }) }
    catch (e) { setLists(before); setError((e as Error).message) }
    setBusy(false)
  }
  // Moving a row pins the whole list as it now stands.
  const place = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || from === to) return
    const ids = rows.map((e) => e.id!); const [x] = ids.splice(from, 1); ids.splice(to, 0, x)
    void save(ids)
  }

  return (
    <section className="pf-glass" style={{ borderRadius: '18px', padding: '20px 22px', marginBottom: '26px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <h2 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-text)', fontSize: '17px', fontWeight: 600, margin: 0 }}>Order of listings</h2>
        <Segmented label="List" value={list} onChange={setList} options={[{ id: 'trending', label: 'Trending' }, { id: 'category', label: 'Category' }, { id: 'company', label: 'Business page' }]} />
      </div>
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' }}>
        {list !== 'company' && <select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)} style={f}>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
        {list === 'category' && <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} style={f}>{MAIN_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.en}</option>)}</select>}
        {list === 'company' && <select aria-label="Business" value={companyId} onChange={(e) => setCompanyId(e.target.value)} style={f}>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        <Chip tone={pinned?.length ? 'gold' : 'neutral'}>{pinned?.length ? 'Your order' : 'Default: soonest event first'}</Chip>
        {!!pinned?.length && <GhostButton disabled={busy} onClick={() => save([])}>Back to default</GhostButton>}
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '0 0 10px' }}>{error}</p>}
      {rows.length === 0 && <p style={{ ...faint, margin: 0 }}>No live listings in this list.</p>}
      <div style={{ maxHeight: '26rem', overflowY: 'auto', opacity: busy ? 0.6 : 1 }}>
        {rows.map((e, i) => {
          const start = eventStart(e)
          return (
            <div key={e.id} style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '9px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
              <span style={{ flex: '0 0 1.8rem', fontFamily: 'var(--font-display)', fontSize: '15px', color: pinnedSet.has(e.id!) ? 'var(--pf-gold)' : 'var(--pf-faint)' }}>{i + 1}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontFamily: 'var(--font-serif)', fontSize: '14px', color: 'var(--pf-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.title}</span>
                <span style={{ ...faint, fontSize: '11px' }}>{e.provider}{list !== 'company' && e.city ? ` · ${e.city}` : ''}</span>
              </span>
              <Chip tone={start !== null ? 'gold' : 'neutral'}>{start !== null ? day(start) : 'Everyday'}</Chip>
              <span style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                <button type="button" aria-label={`Move ${e.title} to the top`} disabled={busy || i === 0} onClick={() => place(i, 0)} style={{ ...arrow, opacity: i === 0 ? 0.35 : 1 }}><ChevronsUp size={15} strokeWidth={1.75} /></button>
                <button type="button" aria-label={`Move ${e.title} up`} disabled={busy || i === 0} onClick={() => place(i, i - 1)} style={{ ...arrow, opacity: i === 0 ? 0.35 : 1 }}><ChevronUp size={15} strokeWidth={1.75} /></button>
                <button type="button" aria-label={`Move ${e.title} down`} disabled={busy || i === rows.length - 1} onClick={() => place(i, i + 1)} style={{ ...arrow, opacity: i === rows.length - 1 ? 0.35 : 1 }}><ChevronDown size={15} strokeWidth={1.75} /></button>
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
