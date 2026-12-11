'use client'
// A business with more than one place (Yuma Lodge: Dakar and Saly). Each
// location has a name, an address and a Google Maps link; a listing then
// picks one. Stored on the company: `locations[]`.
import { useState } from 'react'
import { updateCompany } from '@/lib/firestore'
import { parseMapsLink } from '@/lib/maps-link'
import type { CompanyLocation } from '@/lib/schema'
import { PrimaryButton, fieldStyle } from '@/components/partner/ui'

const f: React.CSSProperties = { ...fieldStyle, minHeight: '38px', padding: '8px 11px', fontSize: '13px' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const rid = () => `loc_${Math.random().toString(36).slice(2, 10)}`

export default function CompanyLocations({ companyId, initial, onChange }: { companyId: string; initial: CompanyLocation[]; onChange?: (l: CompanyLocation[]) => void }) {
  const [rows, setRows] = useState<CompanyLocation[]>(initial)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const put = (next: CompanyLocation[]) => { setRows(next); setDirty(true); setNote('') }
  const set = (i: number, patch: Partial<CompanyLocation>) => put(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))

  const save = async () => {
    const clean = rows.map((r) => {
      const pin = r.mapsLink ? parseMapsLink(r.mapsLink) : null
      return { id: r.id, name: r.name.trim().slice(0, 60), address: r.address.trim().slice(0, 160), mapsLink: r.mapsLink?.trim() || null, lat: pin?.lat ?? r.lat ?? null, lng: pin?.lng ?? r.lng ?? null }
    }).filter((r) => r.name)
    setBusy(true)
    try { await updateCompany(companyId, { locations: clean }); setRows(clean); setDirty(false); setNote('Saved'); onChange?.(clean) }
    catch { setNote('Could not save. Try again.') }
    setBusy(false)
  }

  return (
    <div style={{ maxWidth: '860px' }}>
      {rows.map((r, i) => (
        <div key={r.id} style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
          <input aria-label={`Location ${i + 1} name`} placeholder="Name, for example Saly" value={r.name} onChange={(e) => set(i, { name: e.target.value })} style={{ ...f, flex: '1 1 130px' }} />
          <input aria-label={`Location ${i + 1} address`} placeholder="Address" value={r.address} onChange={(e) => set(i, { address: e.target.value })} style={{ ...f, flex: '2 1 200px' }} />
          <input aria-label={`Location ${i + 1} Google Maps link`} placeholder="Google Maps link" type="url" value={r.mapsLink || ''} onChange={(e) => set(i, { mapsLink: e.target.value, lat: null, lng: null })} style={{ ...f, flex: '2 1 200px' }} />
          <button type="button" aria-label={`Remove location ${i + 1}`} onClick={() => put(rows.filter((_, k) => k !== i))} style={{ width: '30px', background: 'transparent', border: 'none', color: 'var(--pf-faint)', fontSize: '17px', cursor: 'pointer' }}>×</button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
        <button type="button" onClick={() => put([...rows, { id: rid(), name: '', address: '', mapsLink: null, lat: null, lng: null }])} style={{ background: 'transparent', border: 'none', padding: '6px 0', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', cursor: 'pointer' }}>+ Add a location</button>
        {dirty && <PrimaryButton onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save locations'}</PrimaryButton>}
        {note && <span style={faint}>{note}</span>}
      </div>
    </div>
  )
}
