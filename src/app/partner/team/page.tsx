'use client'
// Team: who works in this business and what each person may do. The owner and
// team Admins manage it. Roles are enforced by the Firestore rules; this page
// only edits the invites those rules read.
import { adminApi } from '@/lib/admin-client'
import { notifyDashboard } from '@/lib/notify-client'
import { updateCompany } from '@/lib/firestore'
import BusinessNumbers from '@/components/partner/BusinessNumbers'
import StaffContacts from '@/components/partner/StaffContacts'
import { useState } from 'react'
import { usePartner } from '../PartnerContext'
import { t } from '../i18n'
import Link from 'next/link'
import { getStaffByCompany, inviteStaff, resendInvite, revokeStaff, setStaffRole } from '@/lib/firestore'
import type { StaffMember, StaffRole } from '@/lib/schema'
import { useSWRLite } from '@/lib/swr-lite'
import { ScreenHeader, Chip, PrimaryButton, GhostButton, Segmented, Switch, cardShape, eyebrow, fieldStyle } from '@/components/partner/ui'

const ROLES: StaffRole[] = ['admin', 'manager', 'door', 'bartender', 'waiter']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function PartnerTeam() {
  const { uid, me, role, company, provider, email, locale, refresh } = usePartner()
  const L = (k: string) => t(locale, k)
  const companyId = company?.id
  const { data: staff, reload } = useSWRLite(companyId && uid ? `team:${companyId}` : null,
    () => (role === 'manager' ? adminApi<{ staff: StaffMember[] }>('GET', `/api/partner/team?companyId=${companyId}`).then((r) => r.staff) : getStaffByCompany(uid, companyId!)).catch((e) => { console.error('team load failed:', e); return [] as StaffMember[] }), [uid, companyId, role])
  // A Manager invites anyone below Admin, and changes nobody (Dec 21 #59).
  const isManager = role === 'manager'
  const invitable = isManager ? ROLES.filter((r) => r !== 'admin') : ROLES
  const [pages, setPages] = useState<string[] | null>(null)
  const mgrPages = pages ?? company?.managerPages ?? ['/partner/reservations', '/partner/listings', '/partner/team']
  const togglePage = async (href: string, on: boolean) => {
    const next = on ? [...new Set([...mgrPages, href])] : mgrPages.filter((h) => h !== href)
    setPages(next); setErr('')
    try { await updateCompany(companyId!, { managerPages: next }); await refresh() } catch (e) { console.error('manager tabs failed:', e); setPages(null); setErr(L('team_err_save')) }
  }
  const [inv, setInv] = useState<{ name: string; email: string; role: StaffRole }>({ name: '', email: '', role: 'manager' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const invite = async () => {
    if (!companyId) return
    const mail = inv.email.trim().toLowerCase()
    if (!EMAIL.test(mail)) { setErr(L('team_err_email')); return }
    if ((staff ?? []).some((m) => m.email === mail && m.status === 'active')) { setErr(L('team_err_dupe')); return }
    setBusy(true); setErr('')
    try {
      if (isManager) {
        await adminApi('POST', '/api/partner/team', { companyId, email: mail, name: inv.name.trim(), role: inv.role })
        void notifyDashboard({ kind: 'staff_invite', companyId, email: mail, name: inv.name.trim(), role: inv.role })
      } else await inviteStaff({ companyId, providerId: uid, email: mail, name: inv.name.trim(), role: inv.role, invitedBy: me })
      setInv({ name: '', email: '', role: inv.role })
      await reload()
    } catch (e) { console.error('invite failed:', e); setErr(L('team_err_save')) }
    setBusy(false)
  }
  const change = async (m: StaffMember, next: StaffRole) => {
    setErr('')
    try { await setStaffRole(m, next); await reload() } catch (e) { console.error('role change failed:', e); setErr(L('team_err_save')) }
  }
  const remove = async (m: StaffMember) => {
    setErr('')
    try { await revokeStaff(m); await reload() } catch (e) { console.error('remove failed:', e); setErr(L('team_err_save')) }
  }

  const [sent, setSent] = useState<string[]>([])
  const again = async (m: StaffMember) => { setErr(''); if (await resendInvite(m)) setSent((v) => [...v, m.id!]); else setErr(L('team_err_save')) }

  const people = (staff ?? []).slice().sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active') || ROLES.indexOf(a.role) - ROLES.indexOf(b.role))
  const line: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '12px 0', borderTop: '1px solid var(--pf-border)' }
  const name: React.CSSProperties = { fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px' }
  const sub: React.CSSProperties = { fontFamily: 'var(--font-sans)', color: 'var(--pf-faint)', fontSize: '11.5px', overflow: 'hidden', textOverflow: 'ellipsis' }

  return (
    <div className="pf-in">
      <ScreenHeader title={L('team_title')} aside={<Link href="/partner/activity" style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-gold)', textDecoration: 'none', padding: '10px 0' }}>{L('nav_activity')}</Link>} />

      <div style={{ display: 'grid', gap: '14px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))', alignItems: 'start' }}>
        {/* Who is on the team */}
        <div className="pf-glass" style={cardShape}>
          <div style={eyebrow}>{company?.name}</div>
          {role === 'owner' && (
            <div style={{ ...line, borderTop: 'none' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={name}>{provider?.fullName || email}</div>
                <div style={sub}>{email}</div>
              </div>
              <Chip tone="gold">{L('role_owner')}</Chip>
            </div>
          )}
          {staff === null ? <p style={{ ...sub, margin: '12px 0 0' }}>…</p>
            : people.length === 0 ? <p style={{ ...sub, margin: '12px 0 0' }}>{L('team_empty')}</p>
            : people.map((m, i) => {
              const off = m.status !== 'active'
              const self = m.uid === me
              return (
                <div key={m.id} style={{ ...line, ...(i === 0 && role !== 'owner' ? { borderTop: 'none' } : {}), opacity: off ? 0.55 : 1 }}>
                  <div style={{ flex: 1, minWidth: '9rem' }}>
                    <div style={name}>{m.name || m.email || m.username || m.phone}</div>
                    <div style={sub}>{m.email || (m.username ? `@${m.username}` : m.phone) || ''}</div>
                  </div>
                  {off || self || isManager
                    ? <Chip tone="neutral">{L(`role_${m.role}`)}</Chip>
                    : (
                      <select aria-label={L('team_role')} value={m.role} onChange={(e) => change(m, e.target.value as StaffRole)}
                        style={{ ...fieldStyle, width: 'auto', padding: '7px 10px', fontSize: '12px' }}>
                        {ROLES.map((r) => <option key={r} value={r}>{L(`role_${r}`)}</option>)}
                      </select>
                    )}
                  <Chip tone={off ? 'alert' : m.uid ? 'green' : 'neutral'}>{m.status === 'revoked' ? L('team_revoked') : m.status === 'declined' ? L('team_declined') : m.uid ? L('team_active') : L('team_invited')}</Chip>
                  {!off && !m.uid && m.email && !isManager && <GhostButton disabled={sent.includes(m.id!)} onClick={() => again(m)}>{L(sent.includes(m.id!) ? 'team_resent' : 'team_resend')}</GhostButton>}
                  {!off && !self && !isManager && <GhostButton tone="alert" onClick={() => remove(m)}>{L('team_revoke')}</GhostButton>}
                </div>
              )
            })}
        </div>

        {/* Invite */}
        <div className="pf-glass" style={cardShape}>
          <div style={{ ...eyebrow, marginBottom: '12px' }}>{L('team_invite_title')}</div>
          <div style={{ display: 'grid', gap: '10px' }}>
            <input style={fieldStyle} placeholder={L('team_name_ph')} value={inv.name} onChange={(e) => setInv((v) => ({ ...v, name: e.target.value }))} />
            <input style={fieldStyle} type="email" placeholder={L('team_email_ph')} value={inv.email} onChange={(e) => setInv((v) => ({ ...v, email: e.target.value }))} />
            <Segmented label={L('team_role')} value={inv.role} onChange={(r) => setInv((v) => ({ ...v, role: r }))}
              options={invitable.map((r) => ({ id: r, label: L(`role_${r}`) }))} />
            <p style={{ ...sub, margin: 0, whiteSpace: 'normal', lineHeight: 1.5 }}>{L(`role_${inv.role}_can`)}</p>
            {err && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-alert)', margin: 0 }}>{err}</p>}
            <PrimaryButton disabled={busy || !inv.name.trim() || !inv.email.trim()} onClick={invite}>{busy ? '…' : L('team_invite')}</PrimaryButton>
          </div>
        </div>
      </div>

      {role === 'owner' && company?.id && (
        <div className="pf-glass" style={{ ...cardShape, marginTop: '14px' }}>
          <div style={{ ...eyebrow, marginBottom: '6px' }}>{L('team_mgr_tabs')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px' }}>
            {([['/partner/reservations', 'nav_res'], ['/partner/earnings', 'nav_earn'], ['/partner/listings', 'nav_list'], ['/partner/team', 'nav_team']] as const).map(([href, key]) => (
              <label key={href} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>
                <Switch label={L(key)} on={mgrPages.includes(href)} onChange={(on) => togglePage(href, on)} />{L(key)}
              </label>
            ))}
          </div>
        </div>
      )}
      {/* What each role can do */}
      {company?.id && role === 'owner' && <><BusinessNumbers key={`n${company.id}`} companyId={company.id} locale={locale} onSaved={refresh} /><StaffContacts key={company.id} companyId={company.id} locale={locale} /></>}
      <div className="pf-glass" style={{ ...cardShape, marginTop: '14px' }}>
        <div style={eyebrow}>{L('team_roles_title')}</div>
        {(['owner', ...ROLES] as const).map((r, i) => (
          <div key={r} style={{ ...line, alignItems: 'baseline', ...(i === 0 ? { borderTop: 'none' } : {}) }}>
            <div style={{ ...name, width: '7.5rem', flexShrink: 0 }}>{L(`role_${r}`)}</div>
            <div style={{ flex: 1, minWidth: '14rem', fontFamily: 'var(--font-sans)', color: 'var(--pf-muted)', fontSize: '12.5px', lineHeight: 1.5 }}>{L(`role_${r}_can`)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
