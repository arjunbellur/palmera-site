'use client'
import { useEffect, useState } from 'react'

/** FR / EN. The same navy pill as the menu, so it reads on any background. */
export default function LanguageToggle() {
  const [locale, setLocale] = useState('fr')
  useEffect(() => { const m = document.cookie.match(/(?:^|;\s*)locale=([^;]+)/); setLocale(m ? m[1] : 'fr') }, [])
  const choose = (lang: string) => {
    document.cookie = `locale=${lang};path=/;max-age=${60 * 60 * 24 * 365}`
    document.cookie = `lang_chosen=1;path=/;max-age=${60 * 60 * 24 * 365}`
    setLocale(lang); window.location.reload()
  }
  return (
    <div role="group" aria-label="Langue / Language" style={{ display: 'flex', alignItems: 'center', gap: '0.125rem', background: 'rgba(20,36,76,0.94)', border: '1px solid rgba(245,232,210,0.18)', borderRadius: '0.375rem', padding: '0.1875rem', flexShrink: 0 }}>
      {(['fr', 'en'] as const).map((lang) => { const on = locale === lang; return (
        <button key={lang} type="button" onClick={() => choose(lang)} aria-pressed={on} style={{ minWidth: '2rem', minHeight: '1.75rem', padding: '0 0.4375rem', background: on ? '#F5E8D2' : 'transparent', color: on ? '#0A1328' : '#F5E8D2', border: 'none', borderRadius: '0.25rem', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', letterSpacing: '0.04em', cursor: 'pointer' }}>{lang.toUpperCase()}</button>
      ) })}
    </div>
  )
}
