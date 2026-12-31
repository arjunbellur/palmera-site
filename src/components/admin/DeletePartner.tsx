'use client'
// "Delete partner": one screen with everything that goes and what stays, the
// partner's email typed to confirm, then it is done on the server
// (src/lib/delete-partner.ts). While something is still open, only the reasons
// are shown and there is no button to press.
import { useEffect, useId, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { formatXOF } from '@/lib/money'
import { useEscape } from '@/lib/use-escape'
import { GhostButton, Skeleton, fieldLabel, fieldStyle } from '@/components/partner/ui'
import { DangerButton } from '@/app/admin/ui'
import type { DeletionPlan } from '@/lib/delete-partner'

const text: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', lineHeight: 1.55, margin: 0 }
const muted: React.CSSProperties = { ...text, fontSize: '12px', color: 'var(--pf-muted)' }
const alert: React.CSSProperties = { ...text, color: 'var(--pf-alert)' }

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', padding: '9px 0', borderTop: '1px solid var(--pf-border)' }}>
      <span style={{ ...text, minWidth: 0, overflowWrap: 'anywhere' }}>{label}</span><span style={{ ...text, color: 'var(--pf-muted)', textAlign: 'right' }}>{value}</span>
    </div>
  )
}
const Head = ({ children }: { children: string }) => <h3 style={{ ...text, fontWeight: 600, margin: '18px 0 8px' }}>{children}</h3>

export function DeletePartnerDialog({ uid, onClose, onDeleted }: { uid: string; onClose: () => void; onDeleted: () => void }) {
  const titleId = useId(), inputId = useId()
  const [plan, setPlan] = useState<DeletionPlan | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEscape(busy ? undefined : onClose)
  useEffect(() => {
    let dead = false
    adminApi<{ plan: DeletionPlan }>('GET', `/api/admin/partners?remove=${encodeURIComponent(uid)}`)
      .then((r) => { if (!dead) setPlan(r.plan) }).catch((e) => { if (!dead) setError((e as Error).message) })
    return () => { dead = true }
  }, [uid])

  const blocked = !!plan?.blockers.length
  const ready = !!plan && !blocked && typed.trim().toLowerCase() === plan.confirmWith.toLowerCase()
  const submit = async () => {
    if (!plan || !ready || busy) return
    setBusy(true); setError('')
    try { await adminApi('POST', '/api/admin/partners', { action: 'delete_partner', uid, confirm: typed.trim(), print: plan.print }); onDeleted() }
    catch (e) { setError((e as Error).message); setBusy(false) }
  }

  return (
    <div onClick={() => { if (!busy) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'var(--db-overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <form role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); submit() }}
        style={{ width: '100%', maxWidth: '32rem', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', background: 'var(--db-bg-modal)', border: '1px solid var(--pf-border-strong)', borderRadius: '16px', padding: '24px', boxShadow: '0 24px 48px rgba(0,0,0,0.45)' }}>
        <h2 id={titleId} style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.125rem', fontWeight: 400, letterSpacing: '0.03em', margin: '0 0 4px' }}>
          {plan ? `Delete ${plan.name}` : 'Delete partner'}
        </h2>
        {!plan && !error && <div style={{ marginTop: '16px' }}><Skeleton height="180px" /></div>}

        {plan && blocked && (
          <>
            <p style={{ ...muted, margin: '0 0 12px' }}>Not possible yet</p>
            {plan.blockers.map((b) => <p key={b} style={{ ...alert, padding: '9px 0', borderTop: '1px solid var(--pf-border)' }}>{b}</p>)}
          </>
        )}

        {plan && !blocked && (
          <>
            {plan.paid.bookings > 0 && <p role="alert" style={{ ...alert, margin: '8px 0 0' }}>Guests paid {formatXOF(plan.paid.total)} here, on {plan.paid.bookings} booking{plan.paid.bookings === 1 ? '' : 's'}. Those records stay.</p>}
            <Head>Deleted for good</Head>
            {plan.login.action === 'delete' && <Row label="Login" value={plan.email || 'no email'} />}
            {plan.businesses.map((b) => <Row key={b.id} label={b.name} value={b.listings.length ? b.listings.join(', ') : 'No listings'} />)}
            {plan.goes.map((g) => <Row key={g.label} label={g.label} value={g.n} />)}
            {plan.leavesTeams.length > 0 && <Row label="Leaves the team of" value={plan.leavesTeams.join(', ')} />}
            {plan.keeps.length > 0 && <><Head>Kept</Head>{plan.keeps.map((k) => <Row key={k} label={k} value="" />)}</>}
            <div style={{ marginTop: '20px' }}>
              <label htmlFor={inputId} style={fieldLabel}>Type {plan.confirmWith}</label>
              <input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} style={fieldStyle} />
            </div>
          </>
        )}
        {error && <p role="alert" style={{ ...alert, marginTop: '12px' }}>{error}</p>}
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '20px' }}>
          <GhostButton onClick={onClose} disabled={busy}>{blocked ? 'Close' : 'Cancel'}</GhostButton>
          {plan && !blocked && <DangerButton solid onClick={submit} disabled={!ready || busy}>{busy ? 'Deleting…' : 'Delete for good'}</DangerButton>}
        </div>
      </form>
    </div>
  )
}
