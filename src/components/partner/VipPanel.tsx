'use client'
// A business's past guests, with a VIP switch on each (Jordan, Dec 16 #10).
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { Switch } from '@/components/partner/ui'
import type { PastGuest } from '@/lib/vips'

const STR = {
  en: { title: 'VIP guests', none: 'Nobody has booked with you yet.', hint: 'VIPs come first on waiting lists and for early access.', times: (n: number) => (n === 1 ? '1 booking' : `${n} bookings`), find: 'Find a guest', vip: 'VIP' },
  fr: { title: 'Clients VIP', none: 'Personne n’a encore réservé chez vous.', hint: 'Les VIP passent en premier sur les listes d’attente et pour l’accès anticipé.', times: (n: number) => (n === 1 ? '1 réservation' : `${n} réservations`), find: 'Chercher un client', vip: 'VIP' },
}

export default function VipPanel({ companyId, locale = 'en' }: { companyId: string; locale?: 'fr' | 'en' }) {
  const S = STR[locale]
  const [guests, setGuests] = useState<PastGuest[] | null>(null)
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    adminApi<{ guests: PastGuest[] }>('GET', `/api/partner/guests?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => setGuests(r.guests)).catch((e) => { setGuests([]); setError((e as Error).message) })
  }, [companyId])
  const toggle = async (uid: string, on: boolean) => {
    if (!guests) return
    const before = guests
    const next = guests.map((g) => (g.uid === uid ? { ...g, vip: on } : g))
    setGuests(next); setError('')
    try { await adminApi('POST', '/api/partner/guests', { companyId, vips: next.filter((g) => g.vip).map((g) => g.uid) }) }
    catch (e) { setGuests(before); setError((e as Error).message) }
  }
  const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
  if (!guests) return null
  const vips = guests.filter((g) => g.vip).length
  const shown = guests.filter((g) => !q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 100)
  return (
    <div className="pf-glass" style={{ padding: '16px 20px', borderRadius: '16px', marginBottom: '18px', maxWidth: '720px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
        <span style={{ fontFamily: 'var(--font-display)', fontSize: '26px', fontWeight: 600, color: 'var(--pf-text)' }}>{vips}</span>
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>{S.title}</span>
        <span style={{ ...faint, marginLeft: 'auto' }}>{S.hint}</span>
      </div>
      {guests.length === 0 ? <p style={{ ...faint, margin: '6px 0 0' }}>{S.none}</p> : (
        <>
          {guests.length > 8 && <input aria-label={S.find} placeholder={S.find} value={q} onChange={(e) => setQ(e.target.value)}
            style={{ width: '100%', boxSizing: 'border-box', margin: '12px 0 4px', padding: '8px 12px', borderRadius: '10px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '13px' }} />}
          <div style={{ display: 'grid', marginTop: '8px' }}>
            {shown.map((g) => (
              <div key={g.uid} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0', borderTop: '1px solid var(--pf-border)' }}>
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</span>
                <span style={faint}>{S.times(g.bookings)}</span>
                <Switch label={`${S.vip} · ${g.name}`} on={g.vip} onChange={(on) => toggle(g.uid, on)} />
              </div>
            ))}
          </div>
        </>
      )}
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '10px 0 0' }}>{error}</p>}
    </div>
  )
}
