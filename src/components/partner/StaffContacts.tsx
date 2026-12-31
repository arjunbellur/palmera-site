'use client'
// A venue's staff contacts (Jordan, Dec 19 #47): name, role, WhatsApp.
// Bartenders and waiters get a WhatsApp for every table and drink bought.
// The business's own numbers are in BusinessNumbers.tsx (same record).
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { sendableWhatsApp } from '@/lib/contact'
import { PrimaryButton, GhostButton, fieldStyle } from '@/components/partner/ui'

type Role = 'bouncer' | 'bartender' | 'waiter'
interface Row { name: string; role: Role; phone: string }
const STR = {
  en: { title: 'Staff on WhatsApp', name: 'Name', phone: 'WhatsApp number', add: 'Add', remove: 'Remove', bad: 'That number is not valid.', roles: { bouncer: 'Bouncer', bartender: 'Bartender', waiter: 'Waiter' }, gets: { bartender: 'Tables and drinks', waiter: 'Tables and drinks', bouncer: 'No alerts' } },
  fr: { title: 'Équipe sur WhatsApp', name: 'Nom', phone: 'Numéro WhatsApp', add: 'Ajouter', remove: 'Retirer', bad: 'Ce numéro n’est pas valide.', roles: { bouncer: 'Videur', bartender: 'Barman', waiter: 'Serveur' }, gets: { bartender: 'Tables et boissons', waiter: 'Tables et boissons', bouncer: 'Aucune alerte' } },
}

const staff = (l: Row[]) => l.filter((r) => r.role in STR.en.roles)

export default function StaffContacts({ companyId, locale = 'en' }: { companyId: string; locale?: 'fr' | 'en' }) {
  const S = STR[locale]
  const [list, setList] = useState<Row[] | null>(null)
  const [row, setRow] = useState<Row>({ name: '', role: 'bartender', phone: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    adminApi<{ list: Row[] }>('GET', `/api/partner/staff-contacts?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => setList(staff(r.list))).catch((e) => { setList([]); setError((e as Error).message) })
  }, [companyId])
  const save = async (next: Row[]) => {
    setBusy(true); setError('')
    try { setList(staff((await adminApi<{ list: Row[] }>('POST', '/api/partner/staff-contacts', { companyId, list: next, staffOnly: true })).list)) }
    catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const add = async () => {
    const phone = sendableWhatsApp(row.phone)
    if (!phone) { setError(S.bad); return }
    await save([...(list || []), { ...row, name: row.name.trim(), phone }])
    setRow((r) => ({ name: '', role: r.role, phone: '' }))
  }
  if (!list) return null
  const text: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }
  const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
  return (
    <div className="pf-glass" style={{ padding: '16px 20px', borderRadius: '16px', margin: '18px 0', maxWidth: '720px' }}>
      <div style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>{S.title}</div>
      <div style={{ display: 'grid', marginTop: '8px' }}>
        {list.map((s, i) => (
          <div key={`${s.role}${s.phone}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '9px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
            <span style={{ ...text, flex: 1, minWidth: '8rem' }}>{s.name || s.phone}</span>
            <span style={faint}>{S.roles[s.role]} · {S.gets[s.role]}</span>
            <span style={faint}>{s.phone}</span>
            <GhostButton tone="alert" disabled={busy} onClick={() => save(list.filter((_, n) => n !== i))}>{S.remove}</GhostButton>
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gap: '8px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr))', marginTop: '10px', alignItems: 'center' }}>
        <input aria-label={S.name} placeholder={S.name} style={fieldStyle} value={row.name} onChange={(e) => setRow((r) => ({ ...r, name: e.target.value }))} />
        <select aria-label={locale === 'fr' ? 'Rôle' : 'Role'} style={fieldStyle} value={row.role} onChange={(e) => setRow((r) => ({ ...r, role: e.target.value as Role }))}>
          {(['bartender', 'waiter', 'bouncer'] as Role[]).map((r) => <option key={r} value={r}>{S.roles[r]} · {S.gets[r]}</option>)}
        </select>
        <input aria-label={S.phone} placeholder="+221 77 000 00 00" inputMode="tel" style={fieldStyle} value={row.phone} onChange={(e) => setRow((r) => ({ ...r, phone: e.target.value }))} />
        <div><PrimaryButton disabled={busy || !row.phone.trim()} onClick={add}>{busy ? '…' : S.add}</PrimaryButton></div>
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '10px 0 0' }}>{error}</p>}
    </div>
  )
}
