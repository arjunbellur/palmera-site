'use client'
// Admin: who is on a business's team and with which role. Read-only here; the
// owner and team Admins manage it from the partner dashboard's Team tab.
import { useEffect, useState } from 'react'
import { getStaffByCompany } from '@/lib/firestore'
import type { StaffMember } from '@/lib/schema'
import { Chip } from '@/components/partner/ui'

const ROLE: Record<string, string> = { admin: 'Admin', manager: 'Manager', door: 'Door' }

export default function CompanyTeam({ companyId, providerId, ownerName }: { companyId: string; providerId: string; ownerName?: string | null }) {
  const [staff, setStaff] = useState<StaffMember[] | null>(null)
  useEffect(() => {
    let live = true
    getStaffByCompany(providerId, companyId).then((s) => { if (live) setStaff(s) }).catch(() => { if (live) setStaff([]) })
    return () => { live = false }
  }, [companyId, providerId])

  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid var(--pf-border)' }
  const name: React.CSSProperties = { fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px' }
  const sub: React.CSSProperties = { fontFamily: 'var(--font-sans)', color: 'var(--pf-faint)', fontSize: '11.5px' }
  return (
    <div>
      <div style={{ ...row, borderTop: 'none' }}>
        <div style={{ flex: 1, minWidth: 0 }}><div style={name}>{ownerName || 'Owner'}</div></div>
        <Chip tone="gold">Owner</Chip>
      </div>
      {staff === null ? <p style={sub}>…</p> : staff.length === 0 ? <p style={{ ...sub, margin: '8px 0 0' }}>No one else on this team.</p> : staff.map((m) => (
        <div key={m.id} style={{ ...row, opacity: m.status === 'active' ? 1 : 0.55 }}>
          <div style={{ flex: 1, minWidth: '9rem' }}>
            <div style={name}>{m.name || m.email || m.username || m.phone}</div>
            <div style={sub}>{m.email || (m.username ? `@${m.username}` : m.phone) || ''}</div>
          </div>
          <Chip tone="neutral">{ROLE[m.role] ?? m.role}</Chip>
          <Chip tone={m.status !== 'active' ? 'alert' : m.uid ? 'green' : 'neutral'}>{m.status === 'revoked' ? 'Removed' : m.status === 'declined' ? 'Declined' : m.uid ? 'Active' : 'Invited'}</Chip>
        </div>
      ))}
    </div>
  )
}
