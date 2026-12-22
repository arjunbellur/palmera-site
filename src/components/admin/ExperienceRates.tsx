'use client'
// A listing's own commission (Jordan, Dec 21 #78). Empty = the business's rate.
import { useState } from 'react'
import { setExperienceRate } from '@/lib/firestore'
import type { Experience } from '@/lib/schema'
import { fieldStyle } from '@/components/partner/ui'

const pct = (r: number | null | undefined) => (typeof r === 'number' ? String(+(r * 100).toFixed(2)) : '')
export default function ExperienceRates({ companyId, experiences, rates, businessRate }: { companyId: string; experiences: Experience[]; rates: Record<string, number>; businessRate: number | null }) {
  const [saved, setSaved] = useState(rates)
  const [text, setText] = useState<Record<string, string>>({})
  const [state, setState] = useState<Record<string, string>>({})
  const save = async (id: string) => {
    if (!(id in text)) return
    const v = text[id].trim().replace(',', '.'), n = Number(v)
    if (v !== '' && (!Number.isFinite(n) || n < 0 || n >= 100)) { setState((s) => ({ ...s, [id]: '0 to 99' })); return }
    const rate = v === '' ? null : Math.round(n * 100) / 10000
    if ((saved[id] ?? null) === rate) return
    setState((s) => ({ ...s, [id]: '…' }))
    try {
      await setExperienceRate(companyId, id, rate)
      setSaved((s) => { const next = { ...s }; if (rate === null) delete next[id]; else next[id] = rate; return next })
      setState((s) => ({ ...s, [id]: 'Saved' }))
    } catch { setState((s) => ({ ...s, [id]: 'Not saved' })) }
  }
  const rows = experiences.filter((e) => e.id && e.status !== 'archived').sort((a, b) => a.title.localeCompare(b.title))
  if (!rows.length) return null
  const t: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }
  return (
    <div className="pf-glass" style={{ borderRadius: '16px', padding: '6px 18px', margin: '16px 0', maxWidth: '40rem' }}>
      {rows.map((e, i) => (
        <label key={e.id} style={{ ...t, display: 'flex', alignItems: 'center', gap: '12px', padding: '9px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
          <span style={{ flex: 1, minWidth: 0 }}>{e.title}</span>
          <span aria-live="polite" style={{ fontSize: '12px', color: 'var(--pf-faint)' }}>{state[e.id!] || ''}</span>
          <input inputMode="decimal" aria-label={`Commission on ${e.title}, percent`} placeholder={pct(businessRate) || '—'} value={text[e.id!] ?? pct(saved[e.id!])}
            onChange={(ev) => setText((s) => ({ ...s, [e.id!]: ev.target.value }))} onBlur={() => save(e.id!)} style={{ ...fieldStyle, width: '5rem', textAlign: 'right' }} />%
        </label>
      ))}
    </div>
  )
}
