'use client'
// The switch for the three app emails to guests who booked on the website.
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { Segmented, SettingRow, Switch } from '@/components/partner/ui'

interface S { on: boolean; since: string | null; dailyLimit: number }
export default function AppInvitesPanel() {
  const [s, setS] = useState<S | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { adminApi<{ settings: S }>('GET', '/api/admin/app-invites').then((r) => setS(r.settings)).catch((e) => setError((e as Error).message)) }, [])
  const save = async (b: Partial<S>) => {
    setBusy(true); setError('')
    try { setS((await adminApi<{ settings: S }>('POST', '/api/admin/app-invites', b)).settings) } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  if (!s && !error) return null
  return (
    <section className="pf-glass" style={{ borderRadius: '16px', padding: '6px 20px', marginBottom: '16px' }}>
      {s && <SettingRow first label="App emails to website guests" value={s.on && s.since ? `Bookings since ${new Date(s.since).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' })}` : 'After booking · day before · 2 days after'}
        control={<Switch label="App emails to website guests" on={s.on} disabled={busy} onChange={(on) => save({ on })} />} />}
      {s?.on && <SettingRow label="Pause when emails reach" value="All emails, last 24 hours"
        control={<Segmented label="Pause when emails reach" value={String(s.dailyLimit)} onChange={(v) => save({ dailyLimit: Number(v) })} options={[{ id: '70', label: '70' }, { id: '0', label: 'No limit' }]} />} />}
      {error && <p role="alert" style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-alert)', margin: '10px 0' }}>{error}</p>}
    </section>
  )
}
