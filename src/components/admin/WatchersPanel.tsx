'use client'
// Who at Palmera gets a WhatsApp for every new reservation, at any business.
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { GhostButton, PrimaryButton, Segmented, fieldStyle } from '@/components/partner/ui'

interface W { name: string; phone: string; lang: 'fr' | 'en' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const f: React.CSSProperties = { ...fieldStyle, minHeight: '38px', padding: '8px 11px', fontSize: '13px' }

export default function WatchersPanel() {
  const [list, setList] = useState<W[] | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [lang, setLang] = useState<'fr' | 'en'>('en')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { adminApi<{ watchers: W[] }>('GET', '/api/admin/watchers').then((r) => setList(r.watchers)).catch((e) => { setList([]); setError((e as Error).message) }) }, [])
  const run = async (method: 'POST' | 'DELETE', body: unknown) => {
    setBusy(true); setError('')
    try { const r = await adminApi<{ watchers: W[] }>(method, '/api/admin/watchers', body); setList(r.watchers); if (method === 'POST') { setName(''); setPhone('') } }
    catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  if (!list) return null
  return (
    <section className="pf-glass" style={{ borderRadius: '16px', padding: '18px 20px', marginBottom: '16px' }}>
      <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '16px', fontWeight: 600, color: 'var(--pf-text)', margin: '0 0 4px' }}>Every reservation, on WhatsApp</h2>
      <p style={{ ...faint, margin: '0 0 12px' }}>These numbers get a message for each new reservation at any business.</p>
      {list.map((w, i) => (
        <div key={i} style={{ display: 'flex', gap: '12px', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--pf-border)' }}>
          <span style={{ flex: 1, fontFamily: 'var(--font-sans)', fontSize: '13.5px', color: 'var(--pf-text)' }}>{w.name || 'No name'} <span style={faint}>· {w.phone} · {w.lang.toUpperCase()}</span></span>
          <GhostButton tone="alert" disabled={busy} onClick={() => run('DELETE', { index: i })}>Remove</GhostButton>
        </div>
      ))}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', paddingTop: '12px', borderTop: '1px solid var(--pf-border)' }}>
        <input aria-label="Name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} style={{ ...f, flex: '1 1 9rem' }} />
        <input aria-label="WhatsApp number" placeholder="+221 77 123 45 67" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} style={{ ...f, flex: '1 1 11rem' }} />
        <Segmented label="Language" value={lang} onChange={setLang} options={[{ id: 'en', label: 'EN' }, { id: 'fr', label: 'FR' }]} />
        <PrimaryButton disabled={busy || !phone.trim()} onClick={() => run('POST', { name, phone, lang })}>Add</PrimaryButton>
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '10px 0 0' }}>{error}</p>}
    </section>
  )
}
