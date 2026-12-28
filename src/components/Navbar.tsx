'use client'
import { useState, useEffect } from 'react'
import { trackStoreClick } from '@/lib/ga'
import Link from 'next/link'
import LanguageToggle from './LanguageToggle'
import { APP_STORE_URL } from './AppStoreBadge'
import { onScrollFrame } from '@/lib/scroll-bus'

export default function Navbar({ messages }: { messages: Record<string, string> }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [activeSection, setActiveSection] = useState('')

  const LINKS = [
    ...(messages.events ? [{ label: messages.events, href: '#events', section: 'events' }] : []),
    { label: messages.learn,      href: '#base',      section: 'base' },
    { label: messages.location,   href: '#makes',     section: 'makes' },
    { label: messages.experience, href: '#skills',    section: 'skills' },
    { label: messages.partners,   href: '/dashboard', section: '' },
  ]

  useEffect(() => {
    // Cache refs once — avoids repeated DOM walks on every scroll tick
    const sectionIds = ['events', 'base', 'makes', 'skills', 'story']
    let els: Record<string, Element | null> = {}
    const cacheEls = () => {
      sectionIds.forEach(id => { els[id] = document.getElementById(id) })
    }
    cacheEls()
    window.addEventListener('resize', cacheEls)

    const update = () => {
      let current = ''
      for (const id of sectionIds) {
        const el = els[id]
        if (el) { const r = el.getBoundingClientRect(); if (r.top <= 80 && r.bottom > 80) { current = id; break } }
      }
      setActiveSection(current)
    }

    const unsub = onScrollFrame(update)
    update()
    return () => {
      window.removeEventListener('resize', cacheEls)
      unsub()
    }
  }, [])

  const isActive = (section: string) => !!(section && activeSection === section)
  const linkProps = (l: { href: string; section: string }) => ({ href: l.href, 'data-on': isActive(l.section) ? '' : undefined, 'aria-current': isActive(l.section) ? ('true' as const) : undefined })

  return (
    <nav className="nv" aria-label="Palmera" onKeyDown={(e) => { if (e.key === 'Escape') setMenuOpen(false) }}>
      <div className="site-container nv-bar">
        <Link href="/" className="nv-pill nv-brand">Palmera</Link>
        <div className="nv-links">
          {LINKS.map((l) => <Link key={l.label} {...linkProps(l)} className="nv-pill nv-link">{l.label}</Link>)}
          <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" onClick={() => trackStoreClick('apple', 'nav')} className="nv-pill nv-cta">{messages.earlyAccess}</a>
        </div>
        <LanguageToggle />
        <button type="button" className="nv-pill nv-burger" aria-label="Menu" aria-expanded={menuOpen} aria-controls="nv-menu" onClick={() => setMenuOpen((o) => !o)}><span /><span /><span /></button>
      </div>
      {menuOpen && (
        <div className="site-container nv-drop"><div id="nv-menu" className="nv-menu">
          {LINKS.map((l) => <Link key={l.label} {...linkProps(l)} onClick={() => setMenuOpen(false)}>{l.label}</Link>)}
          <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" className="nv-cta" onClick={() => { trackStoreClick('apple', 'nav_menu'); setMenuOpen(false) }}>{messages.earlyAccess}</a>
        </div></div>
      )}
      <style>{`
        .nv { position: fixed; top: 0; left: 0; right: 0; z-index: 100; padding: 1rem 0; pointer-events: none; }
        .nv-bar { display: flex; gap: 0.5rem; align-items: stretch; }
        .nv-bar > *, .nv-menu { pointer-events: auto; }
        .nv-links { flex: 1; display: flex; gap: 0.5rem; min-width: 0; }
        .nv-pill { display: flex; align-items: center; justify-content: center; min-height: 2.25rem; padding: 0 0.875rem; border-radius: 0.375rem; border: 1px solid rgba(245,232,210,0.18); background: rgba(20,36,76,0.94); color: #F5E8D2; font-family: var(--font-mono); font-size: 0.75rem; letter-spacing: 0.06em; text-transform: uppercase; text-decoration: none; white-space: nowrap; transition: background 0.2s ease, color 0.2s ease; }
        .nv-link { flex: 1 1 auto; }
        .nv-pill[data-on] { background: #F5E8D2; color: #0A1328; border-color: rgba(10,19,40,0.22); }
        .nv-cta, .nv-menu .nv-cta { background: var(--color-tan); color: #0A1328; border-color: rgba(10,19,40,0.12); }
        .nv-burger { display: none; flex-direction: column; gap: 5px; width: 2.75rem; padding: 0; cursor: pointer; }
        .nv-burger span { display: block; width: 18px; height: 1.5px; background: currentColor; transition: transform 0.2s ease, opacity 0.2s ease; }
        .nv-burger[aria-expanded="true"] span:nth-child(1) { transform: translateY(6.5px) rotate(45deg); }
        .nv-burger[aria-expanded="true"] span:nth-child(2) { opacity: 0; }
        .nv-burger[aria-expanded="true"] span:nth-child(3) { transform: translateY(-6.5px) rotate(-45deg); }
        .nv-drop { display: none; }
        .nv-menu { margin-top: 0.5rem; padding: 0.5rem; border-radius: 0.75rem; background: #14244C; border: 1px solid rgba(245,232,210,0.18); box-shadow: 0 1.5rem 3rem rgba(4,10,24,0.35); display: grid; gap: 0.25rem; }
        .nv-menu a { display: flex; align-items: center; min-height: 3rem; padding: 0 0.875rem; border-radius: 0.375rem; color: #F5E8D2; font-family: var(--font-mono); font-size: 0.8125rem; letter-spacing: 0.06em; text-transform: uppercase; text-decoration: none; }
        .nv-menu a[data-on] { background: rgba(245,232,210,0.12); }
        .nv a:focus-visible, .nv button:focus-visible { outline: 2px solid #BB9332; outline-offset: 2px; }
        @media (hover: hover) { .nv-link:not([data-on]):hover { background: #0A1328; } .nv-menu a:not(.nv-cta):hover { background: rgba(245,232,210,0.08); } }
        @media (max-width: 1100px) { .nv-links { display: none; } .nv-brand { margin-right: auto; } .nv-burger { display: flex; } .nv-drop { display: block; } .nv-pill { min-height: 2.5rem; } }
        @media (prefers-reduced-motion: reduce) { .nv * { transition: none !important; } }
      `}</style>
    </nav>
  )
}
