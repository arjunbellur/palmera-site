'use client'
// Tables on one night: free, booked, being paid for, blocked. Tap one to see
// who has it, or to block and free it (Jordan, Dec 22 #83).
import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { auth } from '@/lib/firebase'
import { useEscape } from '@/lib/use-escape'
import type { NightTable, NightType, TableNight as Night, TableState } from '@/lib/table-night'
import { eyebrow, fieldStyle, GhostButton, IconButton, PrimaryButton, Skeleton } from './ui'

const T = {
  en: { tables: 'Tables', night: 'Night', free: 'Free', booked: 'Booked', paying: 'Being paid', blocked: 'Blocked', block: 'Block', unblock: 'Unblock', note: 'Note (optional)', none: 'No table numbers yet', guest: 'Guest', by: 'by', close: 'Close', retry: 'Try again', bad: 'That did not work. Please try again.' },
  fr: { tables: 'Tables', night: 'Soirée', free: 'Libre', booked: 'Réservée', paying: 'Paiement en cours', blocked: 'Bloquée', block: 'Bloquer', unblock: 'Débloquer', note: 'Note (facultatif)', none: 'Pas encore de numéros de table', guest: 'Client', by: 'par', close: 'Fermer', retry: 'Réessayer', bad: 'Cela n’a pas marché. Réessayez.' },
}
const LOOK: Record<TableState, React.CSSProperties> = {
  free: { background: 'var(--pf-sheet)', color: 'var(--pf-text)', border: '1px solid var(--pf-border-strong)' },
  booked: { background: 'var(--pf-green-solid)', color: 'var(--pf-on-green)', border: '1px solid transparent' },
  paying: { background: 'var(--pf-sheet)', color: 'var(--pf-gold)', border: '1px dashed var(--pf-gold)' },
  blocked: { background: 'var(--pf-sheet)', color: 'var(--pf-alert)', border: '1px solid var(--pf-alert)', textDecoration: 'line-through' },
}
const STATES: TableState[] = ['free', 'booked', 'paying', 'blocked']
const sans: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-muted)' }

async function call(fr: boolean, path: string, body?: unknown): Promise<Night> {
  const token = await auth.currentUser?.getIdToken()
  const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token ?? ''}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const d = await res.json().catch(() => null) as { ok?: boolean; error?: string; fr?: string; night?: Night } | null
  if (!res.ok || !d?.ok || !d.night) throw new Error((fr ? d?.fr : d?.error) || T[fr ? 'fr' : 'en'].bad)
  return d.night
}

export default function TableNight({ expId, title, locale, onClose }: { expId: string; title: string; locale: 'fr' | 'en'; onClose: () => void }) {
  const fr = locale === 'fr', L = T[fr ? 'fr' : 'en']
  const [data, setData] = useState<Night | null>(null)
  const [picked, setPicked] = useState<{ optionId: string; number: string } | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const turn = useRef(0)
  useEscape(onClose)
  const load = useCallback(async (night?: string) => {
    const mine = ++turn.current
    setError('')
    try { const d = await call(fr, `/api/partner/tables?expId=${encodeURIComponent(expId)}${night ? `&night=${night}` : ''}`); if (mine === turn.current) setData(d) }
    catch (e) { if (mine === turn.current) setError((e as Error).message) }
  }, [expId, fr])
  useEffect(() => { void load() }, [load])
  const night = data?.night
  // Kept fresh while it is open: tables sell during the evening.
  useEffect(() => { if (!night) return; const id = setInterval(() => { if (!document.hidden) void load(night) }, 30_000); return () => clearInterval(id) }, [night, load])

  const type = data?.types.find((t) => t.optionId === picked?.optionId), table = type?.tables.find((t) => t.number === picked?.number)
  const pick = (t: NightType, x: NightTable) => { setPicked(picked?.optionId === t.optionId && picked.number === x.number ? null : { optionId: t.optionId, number: x.number }); setNote(''); setError('') }
  const change = async (block: boolean) => {
    if (!picked || !data || busy) return
    const mine = ++turn.current
    setBusy(true); setError('')
    try { const d = await call(fr, '/api/partner/tables', { expId, ...picked, night: data.night, block, note }); if (mine === turn.current) setData(d); setPicked(null); setNote('') }
    catch (e) { const message = (e as Error).message; await load(data.night); setError(message) }
    setBusy(false)
  }
  const button = (t: NightType, x: NightTable, spot = false) => {
    const on = picked?.optionId === t.optionId && picked.number === x.number
    return (
      <button key={`${t.optionId}-${x.number}`} type="button" aria-pressed={on} aria-label={`${t.name} ${x.number}, ${L[x.state]}`} title={x.guest || x.note || L[x.state]} onClick={() => pick(t, x)}
        style={{ ...LOOK[x.state], fontFamily: 'var(--font-sans)', fontSize: spot ? '12px' : '13.5px', fontWeight: 600, cursor: 'pointer', borderRadius: spot ? '999px' : '10px', minWidth: spot ? '30px' : '48px', minHeight: spot ? '30px' : '44px', padding: spot ? '2px 7px' : '6px 10px', outline: on ? '2px solid var(--pf-gold)' : undefined, outlineOffset: '2px',
          ...(spot ? { position: 'absolute', left: `${x.x! * 100}%`, top: `${x.y! * 100}%`, transform: 'translate(-50%, -50%)' } : {}) }}>{x.number}</button>
    )
  }
  const all = data?.types.flatMap((t) => t.tables.map((x) => ({ t, x }))) ?? []
  const placed = data?.plan ? all.filter(({ x }) => x.x !== undefined && x.y !== undefined) : []

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'var(--pf-scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <div role="dialog" aria-modal="true" aria-label={`${L.tables}: ${title}`} onClick={(e) => e.stopPropagation()} style={{ background: 'var(--pf-sheet)', border: '1px solid var(--pf-border)', width: 'min(46rem, 100%)', maxHeight: '90dvh', overflowY: 'auto', borderRadius: '18px', padding: '18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '14px' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.25rem' }}>{L.tables}</div>
            <div style={{ ...sans, overflowWrap: 'anywhere' }}>{title}</div>
          </div>
          <IconButton label={L.close} onClick={onClose}><X size={16} strokeWidth={1.75} /></IconButton>
        </div>

        {data && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', marginBottom: '16px' }}>
            {data.fixed ? <span style={{ ...sans, color: 'var(--pf-text)' }}>{new Date(`${data.night}T12:00:00Z`).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</span>
              : <input key={data.night} type="date" aria-label={L.night} defaultValue={data.night} onChange={(e) => { if (/^20\d\d-\d\d-\d\d$/.test(e.target.value)) { setPicked(null); void load(e.target.value) } }} style={{ ...fieldStyle, width: 'auto' }} />}
            {all.length > 0 && STATES.map((s) => <span key={s} style={{ ...sans, display: 'inline-flex', alignItems: 'center', gap: '6px' }}><span aria-hidden style={{ ...LOOK[s], width: '12px', height: '12px', borderRadius: '4px' }} />{L[s]} {all.filter(({ x }) => x.state === s).length}</span>)}
          </div>
        )}

        {!data && !error && <Skeleton height="180px" />}
        {data && all.length === 0 && <p style={{ ...sans, margin: 0 }}>{L.none}</p>}
        {placed.length > 0 && (
          <div style={{ position: 'relative', marginBottom: '16px' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={data!.plan!} alt="" style={{ width: '100%', display: 'block', borderRadius: '12px' }} />
            {placed.map(({ t, x }) => button(t, x, true))}
          </div>
        )}
        {data?.types.map((t) => {
          const rest = t.tables.filter((x) => !placed.some((p) => p.t === t && p.x === x))
          return rest.length > 0 && (
            <div key={t.optionId} style={{ marginBottom: '16px' }}>
              <div style={{ ...eyebrow, marginBottom: '8px' }}>{t.name}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>{rest.map((x) => button(t, x))}</div>
            </div>
          )
        })}

        {type && table && (
          <div className="pf-glass" style={{ borderRadius: '14px', padding: '14px 16px', display: 'grid', gap: '10px' }}>
            <div style={{ ...sans, color: 'var(--pf-text)', fontSize: '14px' }}>{type.name} · {table.number} · {L[table.state]}</div>
            {table.bookingId && <div style={{ ...sans, overflowWrap: 'anywhere' }}>{table.guest || L.guest} · {table.bookingId}</div>}
            {table.state === 'blocked' && (table.note || table.by) && <div style={{ ...sans, overflowWrap: 'anywhere' }}>{[table.note, table.by && `${L.by} ${table.by}`].filter(Boolean).join(' · ')}</div>}
            {table.state === 'free' && !data!.past && (
              <form onSubmit={(e) => { e.preventDefault(); void change(true) }} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={L.note} aria-label={L.note} style={{ ...fieldStyle, flex: '1 1 12rem', width: 'auto' }} />
                <PrimaryButton type="submit" disabled={busy}>{L.block}</PrimaryButton>
              </form>
            )}
            {table.state === 'blocked' && <div><GhostButton disabled={busy} onClick={() => void change(false)}>{L.unblock}</GhostButton></div>}
          </div>
        )}
        {error && <div role="alert" style={{ ...sans, color: 'var(--pf-alert)', marginTop: '12px', display: 'flex', gap: '12px', alignItems: 'center' }}>{error}{!data && <GhostButton onClick={() => void load()}>{L.retry}</GhostButton>}</div>}
      </div>
    </div>
  )
}
