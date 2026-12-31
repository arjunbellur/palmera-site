'use client'
// New on Palmera: the businesses shown in that row, in this order. Nothing is
// added by itself; "Suggested" only proposes. (Server: src/lib/curation.ts.)
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import type { NewView } from '@/lib/curation'
import { GhostButton } from '@/components/partner/ui'
import SpotList, { spotField, spotFaint, type Spot } from './SpotList'

type Row = Spot & { companyId: string; name?: string; live?: number }
export default function NewOnPalmeraPanel() {
  const [view, setView] = useState<NewView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { adminApi<NewView>('GET', '/api/admin/curation?list=new').then(setView).catch((e) => setError((e as Error).message)) }, [])
  if (!view) return error ? <p role="alert" style={{ ...spotFaint, color: 'var(--pf-alert)' }}>{error}</p> : null

  const save = async (next: Row[]) => {
    const before = view
    setView({ ...view, picks: next as NewView['picks'] }); setBusy(true); setError('')
    try { setView(await adminApi<NewView>('POST', '/api/admin/curation', { list: 'new', picks: next.map(({ companyId, from, until, note }) => ({ companyId, from, until, note })) })) }
    catch (e) { setView(before); setError((e as Error).message) }
    setBusy(false)
  }
  const add = (b: { companyId: string; name: string; live: number }) => save([...view.picks, { ...b, from: null, until: null }])
  const can = view.businesses.filter((b) => b.live > 0 && !view.picks.some((p) => p.companyId === b.id))
  return (
    <section className="pf-glass" style={{ borderRadius: '18px', padding: '20px 22px', marginBottom: '26px' }}>
      <h2 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-text)', fontSize: '17px', fontWeight: 600, margin: '0 0 14px' }}>New on Palmera</h2>
      {error && <p role="alert" style={{ ...spotFaint, color: 'var(--pf-alert)', margin: '0 0 10px' }}>{error}</p>}
      {view.picks.length === 0 && <p style={{ ...spotFaint, margin: '0 0 12px' }}>Empty, so members do not see it.</p>}
      <SpotList<Row> rows={view.picks} id={(p) => p.companyId} title={(p) => p.name || null} chip={(p) => (p.live ? `${p.live} live` : 'Nothing live')} busy={busy} onChange={save} />
      <select aria-label="Add a business to New on Palmera" value="" disabled={busy || !can.length} onChange={(ev) => { const b = can.find((x) => x.id === ev.target.value); if (b) void add({ companyId: b.id, name: b.name, live: b.live }) }} style={{ ...spotField, marginTop: '12px', maxWidth: '26rem' }}>
        <option value="">{can.length ? '+ Add a business' : 'No other business is live'}</option>
        {can.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      {view.suggested.length > 0 && (
        <div style={{ marginTop: '18px' }}>
          <p style={{ ...spotFaint, margin: '0 0 8px' }}>Suggested: live for less than 30 days</p>
          <div style={{ display: 'flex', gap: '8px 18px', flexWrap: 'wrap' }}>
            {view.suggested.map((b) => (
              <span key={b.companyId} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>
                {b.name}<span style={spotFaint}>{new Date(`${b.since}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
                <GhostButton ariaLabel={`Add ${b.name}`} disabled={busy} onClick={() => add({ companyId: b.companyId, name: b.name, live: view.businesses.find((x) => x.id === b.companyId)?.live ?? 0 })}>Add</GhostButton>
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
