'use client'
// App settings Palmera controls (Jordan, Dec 17 Night #31 and Dec 19 #45):
// how long a listing shows "New", and which words or subcategories fit which
// weather. Stored in config/app and config/weatherRules; admins write, the
// apps read.
import { useEffect, useState } from 'react'
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { PrimaryButton, fieldStyle } from '@/components/partner/ui'

const KINDS = [['sunny', 'Sunny'], ['rainy', 'Rainy'], ['evening', 'Evening']] as const
const split = (v: string) => [...new Set(v.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean))].slice(0, 60)

export default function AppSettingsPanel() {
  const [days, setDays] = useState('')
  const [rules, setRules] = useState<Record<string, string> | null>(null)
  const [state, setState] = useState('')
  useEffect(() => {
    Promise.all([getDoc(doc(db, 'config', 'app')), getDoc(doc(db, 'config', 'weatherRules'))]).then(([a, w]) => {
      const n = Number(a.data()?.newDays); setDays(n > 0 ? String(n) : '')
      const d = w.data() || {}
      setRules(Object.fromEntries(KINDS.map(([k]) => [k, Array.isArray(d[k]) ? d[k].join(', ') : ''])))
    }).catch(() => setRules({}))
  }, [])
  if (!rules) return null
  const save = async () => {
    setState('…')
    try {
      const n = parseInt(days, 10)
      await setDoc(doc(db, 'config', 'app'), { newDays: n > 0 ? Math.min(365, n) : null, updatedAt: serverTimestamp() }, { merge: true })
      await setDoc(doc(db, 'config', 'weatherRules'), { ...Object.fromEntries(KINDS.map(([k]) => [k, split(rules[k] || '')])), updatedAt: serverTimestamp() }, { merge: true })
      setState('Saved')
    } catch { setState('Could not save. Try again.') }
  }
  const label: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)', display: 'grid', gap: '5px' }
  return (
    <section className="pf-glass" style={{ borderRadius: '16px', padding: '18px 20px', margin: '18px 0', maxWidth: '860px' }}>
      <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '16px', fontWeight: 600, color: 'var(--pf-text)', margin: '0 0 12px' }}>App settings</h2>
      <div style={{ display: 'grid', gap: '12px' }}>
        <label style={{ ...label, maxWidth: '12rem' }}>“New” tag, days
          <input inputMode="numeric" placeholder="App default" style={fieldStyle} value={days} onChange={(e) => setDays(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))} />
        </label>
        {KINDS.map(([k, name]) => (
          <label key={k} style={label}>Perfect for today · {name}
            <input placeholder="beach, pool, rooftop" style={fieldStyle} value={rules[k] || ''} onChange={(e) => setRules({ ...rules, [k]: e.target.value })} />
          </label>
        ))}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}><PrimaryButton onClick={save}>Save</PrimaryButton><span style={{ ...label, display: 'inline' }}>{state}</span></div>
      </div>
    </section>
  )
}
