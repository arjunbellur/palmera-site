'use client'
// One paid spot's list: order, first and last day, a private note, remove.
// The same rows for New on Palmera, Featured tonight and Handpicked (#88).
import { useState } from 'react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { Chip, GhostButton, fieldStyle } from '@/components/partner/ui'
import { NOTE_MAX, dakarDay } from '@/lib/placements'

export interface Spot { from: string | null; until: string | null; note?: string }
export const spotField: React.CSSProperties = { ...fieldStyle, minHeight: '36px', padding: '7px 10px', fontSize: '12.5px' }
export const spotFaint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const arrow: React.CSSProperties = { width: '32px', height: '32px', borderRadius: '9px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-gold)', cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }

function Note({ value, label, disabled, onSave }: { value: string; label: string; disabled: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  return <input aria-label={label} placeholder="Note (only Palmera sees it)" maxLength={NOTE_MAX} value={v} disabled={disabled} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v.trim() !== value) onSave(v.trim()) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} style={{ ...spotField, flex: '1 1 14rem', minWidth: 0 }} />
}

export default function SpotList<R extends Spot>({ rows, id, title, chip, busy, onChange }: { rows: R[]; id: (r: R) => string; /** Null = it is no longer live. */ title: (r: R) => string | null; chip?: (r: R) => string | null; busy: boolean; onChange: (next: R[]) => void }) {
  const today = dakarDay()
  const move = (i: number, d: -1 | 1) => { const n = rows.slice(); [n[i], n[i + d]] = [n[i + d], n[i]]; onChange(n) }
  const patch = (i: number, p: Partial<Spot>) => onChange(rows.map((x, n) => (n === i ? { ...x, ...p } : x)))
  return (
    <>
      {rows.map((r, i) => {
        const name = title(r), tag = chip?.(r), when = r.until && r.until < today ? 'Ended' : r.from && r.from > today ? 'Not started' : null
        return (
          <div key={id(r)} style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', padding: '10px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', opacity: busy ? 0.6 : 1 }}>
            <span style={{ flex: '0 0 1.6rem', fontFamily: 'var(--font-display)', fontSize: '15px', color: 'var(--pf-gold)' }}>{i + 1}</span>
            <span style={{ flex: '2 1 13rem', minWidth: 0, fontFamily: 'var(--font-serif)', fontSize: '14px', color: name ? 'var(--pf-text)' : 'var(--pf-alert)' }}>{name ?? 'No longer live'}</span>
            {tag && <Chip tone="neutral">{tag}</Chip>}
            {when && <Chip tone="gold">{when}</Chip>}
            {(['from', 'until'] as const).map((k) => (
              <label key={k} style={{ ...spotFaint, display: 'flex', alignItems: 'center', gap: '6px' }}>{k === 'from' ? 'From' : 'Until'}
                <input type="date" value={r[k] || ''} disabled={busy || !name} onChange={(ev) => patch(i, { [k]: ev.target.value || null })} style={{ ...spotField, colorScheme: 'dark', width: '9.5rem' }} />
              </label>
            ))}
            <Note key={r.note ?? ''} value={r.note ?? ''} label={`Note: ${name ?? 'pick'}`} disabled={busy || !name} onSave={(note) => patch(i, { note })} />
            <span style={{ display: 'flex', gap: '6px' }}>
              <button type="button" aria-label={`Move ${name ?? 'pick'} up`} disabled={busy || i === 0} onClick={() => move(i, -1)} style={{ ...arrow, opacity: i === 0 ? 0.35 : 1 }}><ChevronUp size={15} strokeWidth={1.75} /></button>
              <button type="button" aria-label={`Move ${name ?? 'pick'} down`} disabled={busy || i === rows.length - 1} onClick={() => move(i, 1)} style={{ ...arrow, opacity: i === rows.length - 1 ? 0.35 : 1 }}><ChevronDown size={15} strokeWidth={1.75} /></button>
            </span>
            <GhostButton tone="alert" disabled={busy} onClick={() => onChange(rows.filter((_, n) => n !== i))}>Remove</GhostButton>
          </div>
        )
      })}
    </>
  )
}
