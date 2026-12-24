'use client'
// New customers: first-time bookers in a period, with a spreadsheet download
// (Jordan, Dec 17 Part 2 #23).
import { useEffect, useMemo, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import type { NewCustomer } from '@/lib/customers'
import { GhostButton, fieldStyle } from '@/components/partner/ui'

const STR = {
  en: { who: 'Who', on: 'On Palmera', off: 'Not on Palmera yet', title: 'New customers', from: 'From', to: 'To', all: 'Everything', csv: 'Download (CSV)', head: ['Name', 'Phone', 'Email', 'First booking', 'What', 'Business', 'Language', 'Bookings', 'Email offers'] },
  fr: { who: 'Qui', on: 'Sur Palmera', off: 'Pas encore sur Palmera', title: 'Nouveaux clients', from: 'Du', to: 'Au', all: 'Tout', csv: 'Télécharger (CSV)', head: ['Nom', 'Téléphone', 'E-mail', 'Première réservation', 'Quoi', 'Établissement', 'Langue', 'Réservations', 'Offres par e-mail'] },
}
const cell = (v: string | number) => { const t = String(v ?? ''); const safe = /^[=+\-@]/.test(t) ? `'${t}` : t; return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe }

export default function NewCustomers({ companyId, locale = 'en' }: { companyId: string; locale?: 'fr' | 'en' }) {
  const S = STR[locale]
  const [rows, setRows] = useState<NewCustomer[] | null>(null)
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [exp, setExp] = useState(''), [who, setWho] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    adminApi<{ customers: NewCustomer[] }>('GET', `/api/partner/customers?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => setRows(r.customers)).catch((e) => { setRows([]); setError((e as Error).message) })
  }, [companyId])
  const events = useMemo(() => [...new Map((rows || []).filter((r) => r.experienceId).map((r) => [r.experienceId, r.title])).entries()], [rows])
  const shown = useMemo(() => (rows || []).filter((r) => (!from || r.date.slice(0, 10) >= from) && (!to || r.date.slice(0, 10) <= to) && (!exp || r.experienceId === exp) && (!who || r.onPalmera === (who === 'on'))), [rows, from, to, exp, who])
  if (!rows) return null
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const download = () => {
    const lines = [S.head, ...shown.map((r) => [r.name, r.phone, r.email, r.date.slice(0, 10), r.title, r.companyName, r.lang.toUpperCase(), r.bookings, r.newsOk ? 'yes' : ''])].map((l) => l.map(cell).join(','))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }))
    a.download = `palmera-new-customers-${new Date().toISOString().slice(0, 10)}.csv`
    a.click(); URL.revokeObjectURL(a.href)
  }
  const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
  const text: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }
  const fr = shown.filter((r) => r.lang === 'fr').length, en = shown.filter((r) => r.lang === 'en').length
  return (
    <div className="pf-glass" style={{ padding: '16px 20px', borderRadius: '16px', margin: '18px 0', maxWidth: companyId === 'all' ? '960px' : '720px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
        <span style={{ fontFamily: 'var(--font-display)', fontSize: '26px', fontWeight: 600, color: 'var(--pf-text)' }}>{shown.length}</span>
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>{S.title}</span>
        {fr + en > 0 && <span style={faint}>{Math.round((fr / (fr + en)) * 100)}% FR · {Math.round((en / (fr + en)) * 100)}% EN</span>}
        <span style={{ marginLeft: 'auto' }}><GhostButton disabled={shown.length === 0} onClick={download}>{S.csv}</GhostButton></span>
      </div>
      <div style={{ display: 'grid', gap: '8px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr))', margin: '12px 0 4px' }}>
        <label style={{ ...faint, display: 'grid', gap: '4px' }}>{S.from}<input type="date" style={fieldStyle} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label style={{ ...faint, display: 'grid', gap: '4px' }}>{S.to}<input type="date" style={fieldStyle} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {rows.some((r) => !r.onPalmera) && <label style={{ ...faint, display: 'grid', gap: '4px' }}>{S.who}<select style={fieldStyle} value={who} onChange={(e) => setWho(e.target.value)}><option value="">{S.all}</option><option value="on">{S.on}</option><option value="off">{S.off}</option></select></label>}
        {events.length > 1 && <label style={{ ...faint, display: 'grid', gap: '4px' }}>{S.head[4]}<select style={fieldStyle} value={exp} onChange={(e) => setExp(e.target.value)}><option value="">{S.all}</option>{events.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select></label>}
      </div>
      <div style={{ display: 'grid', maxHeight: '22rem', overflowY: 'auto' }}>
        {shown.slice(0, 200).map((r) => (
          <div key={`${r.companyId}${r.uid}`} style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'baseline', padding: '8px 0', borderTop: '1px solid var(--pf-border)' }}>
            <span style={{ ...text, flex: '1 1 9rem', minWidth: 0 }}>{r.name || '—'}{r.lang && <span style={{ ...faint, marginLeft: '6px' }}>{r.lang.toUpperCase()}</span>}</span>
            <span style={{ ...faint, flex: '1 1 8rem' }}>{[r.phone, r.email].filter(Boolean).join(' · ')}</span>
            <span style={{ ...faint, flex: '1 1 9rem' }}>{day(r.date)} · {r.title}{companyId === 'all' && r.companyName ? ` · ${r.companyName}` : ''}</span>
          </div>
        ))}
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '10px 0 0' }}>{error}</p>}
    </div>
  )
}
