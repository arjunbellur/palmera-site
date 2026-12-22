'use client'
// Palmera's picks for the daily interest push, with how many members each
// one suits, and the pushes the app sent by itself (Dec 21 #51, #61).
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { PrimaryButton, GhostButton, fieldStyle } from '@/components/partner/ui'
import type { AutoPush, DailyPick } from '@/lib/daily-picks'

const API = '/api/admin/push-daily'
type Day = { date: string; picks: DailyPick[] }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const text: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13.5px', color: 'var(--pf-text)' }
const h2: React.CSSProperties = { fontFamily: 'var(--font-display)', fontSize: '16px', fontWeight: 600, color: 'var(--pf-text)', margin: '0 0 12px' }

export default function DailyPicks({ listings }: { listings: { id: string; title: string }[] }) {
  const [days, setDays] = useState<Day[]>([])
  const [auto, setAuto] = useState<AutoPush[]>([])
  const [date, setDate] = useState(() => new Date(Date.now() + 86400_000).toISOString().slice(0, 10))
  const [id, setId] = useState('')
  const [matched, setMatched] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { adminApi<{ days: Day[]; auto: AutoPush[] }>('GET', API).then((r) => { setDays(r.days); setAuto(r.auto) }).catch((e) => setError((e as Error).message)) }, [])
  useEffect(() => {
    setMatched(null); if (!id) return
    let on = true
    adminApi<{ matched: number }>('GET', `${API}?match=${encodeURIComponent(id)}`).then((r) => { if (on) setMatched(r.matched) }).catch(() => {})
    return () => { on = false }
  }, [id])
  const save = async (day: string, ids: string[]) => {
    setBusy(true); setError('')
    try { setDays((await adminApi<{ days: Day[] }>('POST', API, { date: day, experienceIds: ids })).days); setId('') } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const idsOf = (day: string) => days.find((d) => d.date === day)?.picks.map((p) => p.experienceId) ?? []
  return (
    <div style={{ maxWidth: '720px', marginTop: '26px' }}>
      <h2 style={h2}>Daily picks</h2>
      <div className="pf-glass" style={{ borderRadius: '16px', padding: '16px 20px', marginBottom: '18px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          <input type="date" aria-label="Day" value={date} onChange={(e) => setDate(e.target.value)} style={{ ...fieldStyle, width: 'auto', colorScheme: 'dark' }} />
          <select aria-label="Listing" value={id} onChange={(e) => setId(e.target.value)} style={{ ...fieldStyle, width: 'auto', flex: '1 1 14rem' }}><option value="">Listing…</option>{listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select>
          <PrimaryButton disabled={busy || !id || !date} onClick={() => save(date, [...idsOf(date), id])}>Pick</PrimaryButton>
        </div>
        {id && <p style={{ ...faint, margin: '10px 0 0' }}>{matched === null ? '…' : `${matched} members match`}</p>}
        {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '10px 0 0' }}>{error}</p>}
        {days.flatMap((d) => d.picks.map((p) => (
          <div key={`${d.date}${p.experienceId}`} style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 12px', alignItems: 'center', padding: '10px 0', marginTop: '10px', borderTop: '1px solid var(--pf-border)' }}>
            <span style={{ ...faint, flex: '0 0 5rem' }}>{new Date(`${d.date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
            <span style={{ ...text, flex: '1 1 12rem', minWidth: 0 }}>{p.title} · {p.business}</span><span style={faint}>{p.matched} members</span>
            <GhostButton disabled={busy} onClick={() => save(d.date, idsOf(d.date).filter((x) => x !== p.experienceId))}>Remove</GhostButton>
          </div>
        )))}
      </div>
      {auto.length > 0 && (<>
        <h2 style={h2}>Sent automatically</h2>
        <div className="pf-glass" style={{ borderRadius: '16px', padding: '6px 20px' }}>
          {auto.map((a, i) => (
            <div key={a.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', padding: '10px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
              <span style={{ ...text, flex: '1 1 14rem', minWidth: 0 }}>{a.title}</span>
              <span style={faint}>{[a.reason, a.audience, a.sentCount != null ? `${a.sentCount} phones` : '', a.openedCount != null ? `${a.openedCount} opened` : '', a.at ? new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''].filter(Boolean).join(' · ')}</span>
            </div>
          ))}
        </div>
      </>)}
    </div>
  )
}
