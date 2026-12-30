'use client'
// Admin: a business's team, managed on its behalf. Same invites the partner's
// own Team tab writes (staff docs); the rules let a Palmera admin manage any
// business's team.
import { useEffect, useState } from 'react'
import { getStaffByCompany, inviteStaff, resendInvite, revokeStaff, setStaffRole } from '@/lib/firestore'
import type { StaffMember, StaffRole } from '@/lib/schema'
import { Chip, PrimaryButton, GhostButton, Segmented, fieldStyle } from '@/components/partner/ui'

const ROLES: StaffRole[] = ['admin', 'manager', 'door', 'bartender', 'waiter']
const LABEL: Record<string, string> = { owner: 'Owner', admin: 'Admin', manager: 'Manager', door: 'Door', bartender: 'Bartender', waiter: 'Waiter' }
const CAN: Record<string, string> = {
  owner: 'Everything',
  admin: 'Everything except payouts',
  manager: 'Reservations and listings',
  door: 'Check-in only · palmeraexp.com/door',
  bartender: 'Drinks only · palmeraexp.com/door',
  waiter: 'Drinks and tables · palmeraexp.com/door',
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function CompanyTeam({ companyId, providerId, ownerName, ownerEmail }: { companyId: string; providerId: string; ownerName?: string | null; ownerEmail?: string | null }) {
  const [staff, setStaff] = useState<StaffMember[] | null>(null)
  const [inv, setInv] = useState<{ name: string; email: string; role: StaffRole }>({ name: '', email: '', role: 'manager' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const load = () => getStaffByCompany(providerId, companyId).then(setStaff).catch(() => setStaff([]))
  useEffect(() => { void load() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [companyId, providerId])

  const run = async (fn: () => Promise<unknown>) => {
    setErr('')
    try { await fn(); await load() } catch (e) { console.error('team change failed:', e); setErr('Could not save. Try again.') }
  }
  const invite = async () => {
    const mail = inv.email.trim().toLowerCase()
    if (!EMAIL.test(mail)) { setErr('That email address is not valid.'); return }
    if ((staff ?? []).some((m) => m.email === mail && m.status === 'active')) { setErr('That address is already on the team.'); return }
    setBusy(true)
    await run(async () => { await inviteStaff({ companyId, providerId, email: mail, name: inv.name.trim(), role: inv.role }); setInv((v) => ({ name: '', email: '', role: v.role })) })
    setBusy(false)
  }

  const [sent, setSent] = useState<string[]>([])
  const again = async (m: StaffMember) => { setErr(''); if (await resendInvite(m)) setSent((v) => [...v, m.id!]); else setErr('Could not send. Try again.') }

  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '11px 0', borderTop: '1px solid var(--pf-border)' }
  const name: React.CSSProperties = { fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px' }
  const sub: React.CSSProperties = { fontFamily: 'var(--font-sans)', color: 'var(--pf-faint)', fontSize: '11.5px' }
  const people = (staff ?? []).slice().sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active') || ROLES.indexOf(a.role) - ROLES.indexOf(b.role))
  return (
    <div style={{ display: 'grid', gap: '22px', maxWidth: '720px' }}>
      <div>
        <div style={{ ...row, borderTop: 'none' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={name}>{ownerName || ownerEmail || 'Owner account'}</div>
            <div style={sub}>{ownerEmail || 'no login yet'}</div>
          </div>
          <Chip tone="gold">Owner</Chip>
        </div>
        {staff === null ? <p style={sub}>…</p> : people.map((m) => {
          const off = m.status !== 'active'
          return (
            <div key={m.id} style={{ ...row, opacity: off ? 0.55 : 1 }}>
              <div style={{ flex: 1, minWidth: '9rem' }}>
                <div style={name}>{m.name || m.email || m.username || m.phone}</div>
                <div style={sub}>{m.email || (m.username ? `@${m.username}` : m.phone) || ''}</div>
              </div>
              {off ? <Chip tone="neutral">{LABEL[m.role] ?? m.role}</Chip> : (
                <select aria-label="Role" value={m.role} onChange={(e) => run(() => setStaffRole(m, e.target.value as StaffRole))}
                  style={{ ...fieldStyle, width: 'auto', padding: '7px 10px', fontSize: '12px' }}>
                  {ROLES.map((r) => <option key={r} value={r}>{LABEL[r]}</option>)}
                </select>
              )}
              <Chip tone={off ? 'alert' : m.uid ? 'green' : 'neutral'}>{m.status === 'revoked' ? 'Removed' : m.status === 'declined' ? 'Declined' : m.uid ? 'Active' : 'Invited'}</Chip>
              {!off && !m.uid && m.email && <GhostButton disabled={sent.includes(m.id!)} onClick={() => again(m)}>{sent.includes(m.id!) ? 'Sent' : 'Send again'}</GhostButton>}
              {!off && <GhostButton tone="alert" onClick={() => run(() => revokeStaff(m))}>Remove</GhostButton>}
            </div>
          )
        })}
      </div>

      <div style={{ display: 'grid', gap: '10px' }}>
        <div style={{ ...sub, textTransform: 'uppercase', letterSpacing: '0.12em', fontSize: '10px' }}>Add someone</div>
        <div style={{ display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))' }}>
          <input style={fieldStyle} placeholder="Name" value={inv.name} onChange={(e) => setInv((v) => ({ ...v, name: e.target.value }))} />
          <input style={fieldStyle} type="email" placeholder="email@example.com" value={inv.email} onChange={(e) => setInv((v) => ({ ...v, email: e.target.value }))} />
        </div>
        <Segmented label="Role" value={inv.role} onChange={(r) => setInv((v) => ({ ...v, role: r }))} options={ROLES.map((r) => ({ id: r, label: LABEL[r] }))} />
        <p style={{ ...sub, margin: 0, lineHeight: 1.5 }}>{CAN[inv.role]}</p>
        {err && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-alert)', margin: 0 }}>{err}</p>}
        <div><PrimaryButton disabled={busy || !inv.name.trim() || !inv.email.trim()} onClick={invite}>{busy ? '…' : 'Invite by email'}</PrimaryButton></div>
      </div>

      <div>
        {(['owner', ...ROLES] as const).map((r, i) => (
          <div key={r} style={{ ...row, alignItems: 'baseline', ...(i === 0 ? { borderTop: 'none' } : {}) }}>
            <div style={{ ...name, width: '6.5rem', flexShrink: 0 }}>{LABEL[r]}</div>
            <div style={{ flex: 1, minWidth: '14rem', fontFamily: 'var(--font-sans)', color: 'var(--pf-muted)', fontSize: '12.5px', lineHeight: 1.5 }}>{CAN[r]}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
