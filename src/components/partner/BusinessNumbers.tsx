'use client'
// A business's WhatsApp numbers (item 106): a label, what each receives, and
// which one the apps' Message button writes to. Saved as they are changed.
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { ALERT_KEYS, type AlertKey, type BusinessNumber } from '@/lib/business-numbers'
import { prettyPhone, sendableWhatsApp } from '@/lib/contact'
import { Chip, GhostButton, PrimaryButton, Switch, fieldStyle } from '@/components/partner/ui'

const STR = {
  en: { title: 'WhatsApp numbers', label: 'Label', phone: 'WhatsApp number', add: 'Add', remove: 'Remove', bad: 'That number is not valid.', dupe: 'That number is already there.', message: 'Message button', main: 'Confirm and Decline', soon: 'Payouts: waiting for WhatsApp',
    alerts: { bookings: 'Bookings', cancellations: 'Cancellations', payouts: 'Payouts' }, labels: ['Owner', 'Reservations', 'Manager', 'Accounting'] },
  fr: { title: 'Numéros WhatsApp', label: 'Libellé', phone: 'Numéro WhatsApp', add: 'Ajouter', remove: 'Retirer', bad: 'Ce numéro n’est pas valide.', dupe: 'Ce numéro est déjà là.', message: 'Bouton Message', main: 'Confirmer et Refuser', soon: 'Versements : en attente de WhatsApp',
    alerts: { bookings: 'Réservations', cancellations: 'Annulations', payouts: 'Versements' }, labels: ['Propriétaire', 'Réservations', 'Gérant', 'Comptabilité'] },
}

export default function BusinessNumbers({ companyId, locale = 'en', onSaved }: { companyId: string; locale?: 'fr' | 'en'; onSaved?: () => unknown }) {
  const S = STR[locale]
  const [rows, setRows] = useState<BusinessNumber[] | null>(null)
  const [payoutsReady, setPayoutsReady] = useState(true)
  const [draft, setDraft] = useState({ label: '', phone: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    adminApi<{ numbers: BusinessNumber[]; payoutsReady: boolean }>('GET', `/api/partner/staff-contacts?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => { setRows(r.numbers); setPayoutsReady(r.payoutsReady) }).catch((e) => setError((e as Error).message))
  }, [companyId])
  const save = async (next: BusinessNumber[]): Promise<boolean> => {
    const before = rows
    setBusy(true); setError(''); setRows(next)
    try {
      const moved = next.find((r) => r.message)?.phone !== before?.find((r) => r.message)?.phone
      setRows((await adminApi<{ numbers: BusinessNumber[] }>('POST', '/api/partner/staff-contacts', { companyId, numbers: next, message: next.find((r) => r.message)?.phone ?? null })).numbers)
      if (moved) await onSaved?.()
      return true
    } catch (e) { setRows(before); setError((e as Error).message); return false } finally { setBusy(false) }
  }
  const change = (phone: string, patch: Partial<BusinessNumber>) => save(rows!.map((r) => (r.phone === phone ? { ...r, ...patch } : r)))
  const add = async () => {
    const phone = sendableWhatsApp(draft.phone)
    if (!phone) { setError(S.bad); return }
    if (rows!.some((r) => r.phone === phone)) { setError(S.dupe); return }
    if (await save([...rows!, { phone, label: draft.label.trim(), name: '', alerts: { bookings: true, cancellations: true, payouts: false }, main: false, message: false }])) setDraft({ label: '', phone: '' })
  }
  const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
  if (!rows) return error ? <p role="alert" style={{ ...faint, color: 'var(--pf-alert)' }}>{error}</p> : null
  const toggle = (r: BusinessNumber, k: AlertKey) => (
    <label key={k} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>
      <Switch label={`${S.alerts[k]} · ${r.label || r.phone}`} on={r.alerts[k]} disabled={busy} onChange={(on) => change(r.phone, { alerts: { ...r.alerts, [k]: on } })} />{S.alerts[k]}
    </label>
  )
  return (
    <div className="pf-glass" style={{ padding: '16px 20px', borderRadius: '16px', margin: '18px 0', maxWidth: '720px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)', flex: 1 }}>{S.title}</span>
        {!payoutsReady && rows.some((r) => r.alerts.payouts) && <Chip tone="gold">{S.soon}</Chip>}
      </div>
      {rows.map((r, i) => (
        <div key={r.phone} style={{ display: 'grid', gap: '10px', padding: '14px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <input aria-label={S.label} placeholder={r.name || S.label} defaultValue={r.label} key={r.label} list={`labels-${companyId}`} maxLength={40} disabled={busy}
              onBlur={(e) => { const label = e.target.value.trim(); if (label !== r.label) void change(r.phone, { label }) }} style={{ ...fieldStyle, width: '11rem', flex: '0 1 11rem' }} />
            <span style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', flex: 1, minWidth: '9rem' }}>{prettyPhone(r.phone)}</span>
            {r.main && <Chip tone="neutral">{S.main}</Chip>}
            {!r.main && !r.message && <GhostButton tone="alert" disabled={busy} onClick={() => save(rows.filter((x) => x.phone !== r.phone))}>{S.remove}</GhostButton>}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 20px', alignItems: 'center' }}>
            {ALERT_KEYS.map((k) => toggle(r, k))}
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '26px', fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>
              <input type="radio" name={`message-${companyId}`} checked={r.message} disabled={busy} onChange={() => save(rows.map((x) => ({ ...x, message: x.phone === r.phone })))} style={{ accentColor: 'var(--pf-gold-deep)', width: '18px', height: '18px', margin: 0 }} />{S.message}
            </label>
          </div>
        </div>
      ))}
      <datalist id={`labels-${companyId}`}>{S.labels.map((l) => <option key={l} value={l} />)}</datalist>
      <div style={{ display: 'grid', gap: '8px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr))', marginTop: '10px', alignItems: 'center' }}>
        <input aria-label={S.label} placeholder={S.label} list={`labels-${companyId}`} maxLength={40} style={fieldStyle} value={draft.label} onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))} />
        <input aria-label={S.phone} placeholder="+221 77 000 00 00" inputMode="tel" style={fieldStyle} value={draft.phone} onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))} />
        <div><PrimaryButton disabled={busy || !draft.phone.trim()} onClick={add}>{busy ? '…' : S.add}</PrimaryButton></div>
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '10px 0 0' }}>{error}</p>}
    </div>
  )
}
