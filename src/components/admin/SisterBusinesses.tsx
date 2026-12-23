'use client'
// Businesses to recommend after a booking (Jordan, Dec 22 #79). Those under
// the same owner are linked by themselves; this links the others, both ways.
import { useEffect, useState } from 'react'
import { getAllCompanies, linkCompanies } from '@/lib/firestore'
import type { Company } from '@/lib/schema'
import { Chip, fieldStyle } from '@/components/partner/ui'

export default function SisterBusinesses({ company }: { company: Company }) {
  const [all, setAll] = useState<Company[]>([])
  const [linked, setLinked] = useState<string[]>(company.linkedCompanyIds ?? [])
  const [error, setError] = useState('')
  useEffect(() => { getAllCompanies().then((x) => setAll(x.filter((c) => c.id !== company.id && c.name))).catch(() => {}) }, [company.id])
  const same = all.filter((c) => c.providerId === company.providerId), others = all.filter((c) => c.providerId !== company.providerId).sort((a, b) => a.name.localeCompare(b.name))
  const set = async (id: string, on: boolean) => {
    const before = linked
    setError(''); setLinked(on ? [...linked, id] : linked.filter((x) => x !== id))
    try { await linkCompanies(company.id!, id, on) } catch { setLinked(before); setError('Not saved. Try again.') }
  }
  const chip: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: '6px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 14px', alignItems: 'center', margin: '0 0 16px' }}>
      {same.map((c) => <span key={c.id} style={chip}>{c.name} <Chip tone="neutral">Same owner</Chip></span>)}
      {others.filter((c) => linked.includes(c.id!)).map((c) => <span key={c.id} style={chip}>{c.name}<button type="button" aria-label={`Unlink ${c.name}`} onClick={() => set(c.id!, false)} style={{ background: 'none', border: 'none', color: 'var(--pf-faint)', cursor: 'pointer', padding: '6px' }}>✕</button></span>)}
      <select aria-label="Link a business" value="" onChange={(e) => { if (e.target.value) void set(e.target.value, true) }} style={{ ...fieldStyle, width: 'auto' }}>
        <option value="">Link a business…</option>{others.filter((c) => !linked.includes(c.id!)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {error && <span role="alert" style={{ ...chip, color: 'var(--pf-alert)' }}>{error}</span>}
    </div>
  )
}
