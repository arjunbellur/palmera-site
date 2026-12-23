'use client'
// A table type's numbers, and where each one sits on the venue's plan
// (Jordan, Dec 22 #83). Tap a number, then tap the plan. A number without a
// spot still works: the app then shows the plan alone.
import { useState } from 'react'
import type { Option } from '@/lib/schema'

export const cleanNumbers = (v: string) => [...new Set(v.split(/[,;\n]+/).map((n) => n.trim().slice(0, 8)).filter(Boolean))].slice(0, 80)
type Spot = { number: string; x: number; y: number }

export default function TablePlan({ o, planUrl, locale, onChange, box, mini }: { o: Option; planUrl?: string | null; locale: 'fr' | 'en'; onChange: (patch: Partial<Option>) => void; box: React.CSSProperties; mini: React.CSSProperties }) {
  const [active, setActive] = useState('')
  const numbers = o.tableNumbers ?? [], spots = o.tableSpots ?? []
  const T = locale === 'fr' ? { n: 'Numéros de table', c: (k: number) => `${k} table${k > 1 ? 's' : ''}` } : { n: 'Table numbers', c: (k: number) => `${k} table${k === 1 ? '' : 's'}` }
  const put = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!active) return
    const r = e.currentTarget.getBoundingClientRect(), at = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000
    const spot: Spot = { number: active, x: at((e.clientX - r.left) / r.width), y: at((e.clientY - r.top) / r.height) }
    const next = [...spots.filter((s) => s.number !== active), spot]
    onChange({ tableSpots: next }); setActive(numbers.find((n) => !next.some((s) => s.number === n)) ?? '')
  }
  return (
    <div style={{ flex: '1 1 100%', display: 'grid', gap: '0.5rem' }}>
      <label style={{ ...mini, marginBottom: 0 }}>{T.n}{numbers.length ? ` · ${T.c(numbers.length)}` : ''}
        <input style={{ ...box, width: '100%', display: 'block', marginTop: '0.25rem' }} placeholder="41, 43, 52" defaultValue={numbers.join(', ')} key={o.id || o.name}
          onBlur={(e) => { const list = cleanNumbers(e.target.value); onChange({ tableNumbers: list.length ? list : null, tableSpots: spots.filter((s) => list.includes(s.number)) }) }} />
      </label>
      {planUrl && numbers.length > 0 && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
            {numbers.map((n) => { const placed = spots.some((s) => s.number === n); return (
              <button key={n} type="button" aria-pressed={active === n} onClick={() => setActive(active === n ? '' : n)}
                style={{ ...box, cursor: 'pointer', borderColor: active === n ? 'var(--db-gold)' : 'var(--db-border)', color: placed || active === n ? 'var(--db-gold)' : 'var(--db-text)' }}>{n}{placed ? ' ✓' : ''}</button>) })}
          </div>
          <div onClick={put} style={{ position: 'relative', maxWidth: '40rem', cursor: active ? 'crosshair' : 'default' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={planUrl} alt="" style={{ width: '100%', display: 'block', borderRadius: '0.5rem' }} />
            {spots.map((s) => <span key={s.number} style={{ position: 'absolute', left: `${s.x * 100}%`, top: `${s.y * 100}%`, transform: 'translate(-50%, -50%)', pointerEvents: 'none', background: o.color || '#BB9332', color: '#fff', textShadow: '0 1px 2px #000', border: '2px solid #fff', borderRadius: '999px', padding: '0.0625rem 0.4375rem', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', fontWeight: 600 }}>{s.number}</span>)}
          </div>
        </>
      )}
    </div>
  )
}
