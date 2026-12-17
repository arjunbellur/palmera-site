'use client'
import { useEffect, useState } from 'react'
// Shared visual vocabulary for the /partner surface, ported from the Claude
// Design mockup. Everything reads --pf-* tokens so light/dark come free.
//
// Font mapping: the mockup used Google stand-ins (Cormorant / Source Serif /
// IBM Plex Mono) because it couldn't load our licensed faces. We keep the same
// ROLES but bind them to the real brand fonts:
//   display numerals + headings → var(--font-display)  (Google Sans Flex)
//   body copy                   → var(--font-serif)    (LT Superior Serif)
//   labels, data, chrome        → var(--font-sans)     (Geist Mono)
import type { CSSProperties, ReactNode } from 'react'

export const card: CSSProperties = {
  padding: '18px',
  borderRadius: '16px',
  background: 'var(--pf-card)',
  border: '1px solid var(--pf-border)',
}

/** Shape-only card style for glass surfaces — pair with className="pf-glass"
 *  (the class carries background/border/blur/hover; inline would override). */
export const cardShape: CSSProperties = { padding: '18px', borderRadius: '16px' }

export const eyebrow: CSSProperties = {
  fontFamily: 'var(--font-sans)',
  fontSize: '11px',
  letterSpacing: '0.09em',
  textTransform: 'uppercase',
  color: 'var(--pf-faint)',
}

export const numeral: CSSProperties = {
  fontFamily: 'var(--font-display)',
  fontWeight: 500,
  color: 'var(--pf-text)',
  lineHeight: 1,
}

export const bodyText: CSSProperties = {
  fontFamily: 'var(--font-serif)',
  color: 'var(--pf-muted)',
  fontSize: '0.9375rem',
  lineHeight: 1.6,
}

export const mono: CSSProperties = { fontFamily: 'var(--font-sans)', color: 'var(--pf-muted)' }

/** Section heading with the small gold eyebrow above it. */
/** Page header — eyebrow with a gold rule, display title with a sheen, serif
 *  intro; an optional `aside` slot (actions, a chip) sits on the right. The
 *  page ground behind it carries the ambient light (.pf-ambient on <main>). */
export function ScreenHeader({ title, intro, aside, eyebrow: over }: { label?: string; title: string; intro?: string; aside?: ReactNode; /** One quiet line above the title (Home: the business name). */ eyebrow?: string }) {
  // An app title, not a letterhead: the name of the screen, one quiet line
  // under it at most, the screen's own controls on the right. (`label` is
  // still accepted so callers need no change; it is no longer drawn.)
  return (
    <header style={{ marginBottom: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
      <div style={{ minWidth: 0 }}>
        {over && <div style={{ ...eyebrow, marginBottom: '8px' }}>{over}</div>}
        <h1 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: 'clamp(1.5rem, 2.6vw, 1.875rem)', fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.15, margin: 0 }}>{title}</h1>
        {intro && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', lineHeight: 1.5, color: 'var(--pf-faint)', margin: '6px 0 0', maxWidth: '44rem' }}>{intro}</p>}
      </div>
      {aside && <div style={{ flexShrink: 0 }}>{aside}</div>}
    </header>
  )
}

/** An amount plus its independent currency suffix, as the mockup lays it out. */
export function Money({ amount, size = 27, currency = 'XOF' }: { amount: string; size?: number; currency?: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: size > 34 ? '8px' : '5px' }}>
      <span style={{ ...numeral, fontSize: `${size}px`, fontWeight: size > 34 ? 600 : 500 }}>{amount}</span>
      <span style={{ fontFamily: 'var(--font-sans)', fontSize: size > 34 ? '13px' : '11px', color: 'var(--pf-muted)' }}>{currency}</span>
    </span>
  )
}

/** Small stat tile: mono label above a serif numeral. */
export function StatTile({ label, amount, sub, currency }: { label: string; amount: string; sub?: ReactNode; currency?: string }) {
  return (
    <div className="pf-glass" style={cardShape}>
      <div style={eyebrow}>{label}</div>
      <div style={{ marginTop: '6px' }}><Money amount={amount} currency={currency} /></div>
      {sub && <div style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-muted)', marginTop: '8px' }}>{sub}</div>}
    </div>
  )
}

const TONES = {
  gold: { color: 'var(--pf-gold)', bg: 'var(--pf-gold-soft)' },
  green: { color: 'var(--pf-on-green)', bg: 'var(--pf-green-solid)' },
  alert: { color: 'var(--pf-alert)', bg: 'var(--pf-alert-soft)' },
  neutral: { color: 'var(--pf-faint)', bg: 'var(--pf-card)' },
} as const
export type Tone = keyof typeof TONES

export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  const t = TONES[tone]
  return (
    <span className="pf-cap" style={{ fontFamily: 'var(--font-sans)', fontSize: '10px', letterSpacing: '0.08em', textTransform: 'uppercase', color: t.color, background: t.bg, padding: '3px 9px', borderRadius: '999px', whiteSpace: 'nowrap', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18)' }}>
      {children}
    </span>
  )
}

/** Empty state — a first-class screen here, since a new partner sees these first.
    Mockup idiom: the icon sits in a thin gold circle, and an optional mono chip
    carries the one reassuring fact ("paid every two weeks"). */
export function EmptyState({ icon, title, body, chip, action }: { icon: ReactNode; title: string; body: string; chip?: string; action?: ReactNode }) {
  return (
    <div className="pf-glass" style={{ ...cardShape, padding: '38px 22px', textAlign: 'center', borderRadius: '18px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
      <div style={{ width: '54px', height: '54px', borderRadius: '50%', border: '1px solid var(--pf-border-strong)', display: 'grid', placeItems: 'center', color: 'var(--pf-gold)', fontSize: '22px' }}>{icon}</div>
      <p style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.25rem', fontWeight: 400, letterSpacing: '0.03em', margin: 0 }}>{title}</p>
      <p style={{ ...bodyText, fontSize: '0.875rem', margin: 0, maxWidth: '40ch' }}>{body}</p>
      {chip && (
        <span style={{ marginTop: '4px', fontFamily: 'var(--font-sans)', fontSize: '10.5px', letterSpacing: '0.08em', color: 'var(--pf-gold)', border: '1px solid var(--pf-border-strong)', borderRadius: '20px', padding: '7px 14px' }}>{chip}</span>
      )}
      {action && <div style={{ marginTop: '6px' }}>{action}</div>}
    </div>
  )
}

export function PrimaryButton({ children, onClick, href, disabled, fullWidth, type = 'button', ariaLabel }: {
  children: ReactNode; onClick?: () => void; href?: string
  /** The props partner pages used to clone this button for. */
  disabled?: boolean; fullWidth?: boolean; type?: 'button' | 'submit'; ariaLabel?: string
}) {
  const style: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '10px 20px', minHeight: '40px',
    width: fullWidth ? '100%' : undefined, flex: fullWidth ? 1 : undefined,
    background: 'var(--pf-gold-deep)', border: 'none', borderRadius: '999px', color: '#f4ecdb',
    boxShadow: disabled ? 'none' : '0 0 18px rgba(190,154,86,0.28)', opacity: disabled ? 0.6 : 1,
    fontFamily: 'var(--font-sans)', fontSize: '12.5px', letterSpacing: '0.05em', cursor: disabled ? 'default' : 'pointer', textDecoration: 'none',
  }
  const cls = disabled ? 'pf-cap' : 'pf-cap pf-cap-primary'
  return href
    ? <a href={href} className={cls} style={style} aria-label={ariaLabel}>{children}</a>
    : <button type={type} onClick={onClick} disabled={disabled} className={cls} style={style} aria-label={ariaLabel}>{children}</button>
}

export function GhostButton({ children, onClick, tone = 'neutral', ariaLabel, disabled }: { children: ReactNode; onClick?: () => void; tone?: Tone; ariaLabel?: string; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={ariaLabel} className="pf-cap pf-cap-ghost" style={{
      padding: '9px 16px', minHeight: '40px', background: 'transparent', borderRadius: '999px', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
      border: `1px solid ${tone === 'alert' ? 'color-mix(in srgb, var(--pf-alert) 40%, transparent)' : 'var(--pf-border-strong)'}`,
      color: tone === 'alert' ? 'var(--pf-alert)' : 'var(--pf-muted)',
      fontFamily: 'var(--font-sans)', fontSize: '12.5px', letterSpacing: '0.04em',
    }}>{children}</button>
  )
}

/** 40×40 icon-only button for shell headers (theme, sign out, close). */
export function IconButton({ children, onClick, label, tone = 'neutral' }: { children: ReactNode; onClick?: () => void; label: string; tone?: 'neutral' | 'gold' }) {
  return (
    // Safari doesn't reliably lay out grid/flex children of a <button>, so the
    // button is a fixed box with zero padding and an inner span does the
    // centering. flexShrink:0 stops rails/headers from squeezing it.
    <button type="button" onClick={onClick} aria-label={label} title={label} className="pf-cap pf-cap-ghost" style={{
      width: '40px', height: '40px', minWidth: '40px', minHeight: '40px', flexShrink: 0, padding: 0, margin: 0, boxSizing: 'border-box',
      borderRadius: '999px', border: '1px solid var(--pf-border)', background: 'transparent',
      color: tone === 'gold' ? 'var(--pf-gold)' : 'var(--pf-faint)', cursor: 'pointer', lineHeight: 0, overflow: 'hidden',
    }}>
      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', lineHeight: 0 }}>{children}</span>
    </button>
  )
}

/** The spinner that was pasted into seven files. */
export function Spinner() {
  return <div style={{ width: '2rem', height: '2rem', border: '2px solid rgba(190,154,86,0.15)', borderTopColor: 'var(--pf-gold)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
}

/** Search box used by every filterable list — icon, clear button, 40px. */
export function SearchInput({ value, onChange, placeholder, ariaLabel }: {
  value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel?: string
}) {
  return (
    <div style={{ position: 'relative', flex: '1 1 14rem', maxWidth: '22rem' }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
        style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--pf-faint)', pointerEvents: 'none' }}>
        <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
      </svg>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        aria-label={ariaLabel || placeholder || 'Search'} className="pf-cap-field"
        style={{ ...fieldStyle, borderRadius: '999px', paddingLeft: '34px', paddingRight: value ? '34px' : '12px' }} />
      {value && (
        <button onClick={() => onChange('')} aria-label="Clear search"
          style={{ position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)', width: '32px', height: '32px', border: 'none', background: 'transparent', color: 'var(--pf-faint)', cursor: 'pointer', fontSize: '14px', lineHeight: 1 }}>×</button>
      )}
    </div>
  )
}

/** Shared field styles for pf-family forms (settings, supplier, marketplace, admin). */
export const fieldStyle: CSSProperties = {
  width: '100%', padding: '10px 12px', minHeight: '40px', borderRadius: '10px',
  border: '1px solid var(--pf-border)', background: 'var(--pf-bg)',
  color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '13.5px',
}
export const fieldLabel: CSSProperties = {
  display: 'block', fontFamily: 'var(--font-sans)', fontSize: '11px',
  letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--pf-faint)', margin: '12px 0 6px',
}

/** Shimmer placeholder shaped like the content it's waiting for. */
export function Skeleton({ height, style }: { height: string | number; style?: CSSProperties }) {
  return <div className="pf-skel" style={{ height, ...style }} />
}

/** An on/off switch. 44px wide so it is easy to hit with a thumb. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      style={{ width: '44px', height: '26px', flexShrink: 0, borderRadius: '999px', border: '1px solid var(--pf-border-strong)', background: on ? 'var(--pf-gold-deep)' : 'var(--pf-card)', position: 'relative', cursor: disabled ? 'default' : 'pointer', padding: 0, opacity: disabled ? 0.5 : 1, transition: 'background 0.15s ease' }}>
      <span style={{ position: 'absolute', top: '2px', left: on ? '20px' : '2px', width: '20px', height: '20px', borderRadius: '50%', background: on ? '#ebe8db' : 'var(--pf-faint)', transition: 'left 0.15s ease' }} />
    </button>
  )
}

/** Two or three choices side by side, one always chosen. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (next: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'flex', border: '1px solid var(--pf-border-strong)', borderRadius: '999px', overflow: 'hidden', flexShrink: 0 }}>
      {options.map((o) => {
        const chosen = o.id === value
        return (
          <button key={o.id} type="button" role="radio" aria-checked={chosen} onClick={() => !chosen && onChange(o.id)}
            style={{ padding: '8px 14px', minWidth: '58px', border: 'none', background: chosen ? 'var(--pf-gold-deep)' : 'transparent', color: chosen ? '#ebe8db' : 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '11px', letterSpacing: '0.06em', cursor: chosen ? 'default' : 'pointer' }}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** One row of a settings list: what it is, where it goes, and its control.
 *  The value is the real thing (the address, the number), never a sentence. */
export function SettingRow({ icon, label, value, control, first }: { icon?: ReactNode; label: ReactNode; value?: ReactNode; control: ReactNode; first?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 0', minHeight: '52px', boxSizing: 'border-box', borderTop: first ? 'none' : '1px solid var(--pf-border)' }}>
      {icon && <span aria-hidden style={{ color: 'var(--pf-gold)', display: 'flex', flexShrink: 0 }}>{icon}</span>}
      <span style={{ minWidth: 0, flex: 1 }}>
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', display: 'block' }}>{label}</span>
        {value && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-muted)', display: 'block', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>}
      </span>
      {control}
    </div>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', margin: '28px 0 12px' }}>
      <h2 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.0625rem', fontWeight: 400, letterSpacing: '0.03em', margin: 0 }}>{children}</h2>
      {action}
    </div>
  )
}

/** Overview-first sections (Arjun, 2026-10-31): a page is a list of collapsed
 *  sections, each with a one-line digest, that expand in place — so a dense
 *  block never buries the one below it. Open/closed state is remembered per
 *  section id in localStorage. `summary` stays visible when open, muted. */
export function Disclosure({ id, title, summary, defaultOpen = false, needsAction = false, action, children }: {
  id: string; title: ReactNode; summary?: ReactNode; defaultOpen?: boolean
  /** Something inside is waiting on the person. The section then opens every
   *  time, whatever was remembered: a section closed last week must not hide
   *  this week's work. It can still be closed for the current visit. */
  needsAction?: boolean
  action?: ReactNode; children: ReactNode
}) {
  const key = `palmera.section.${id}`
  const [open, setOpen] = useState<boolean>(defaultOpen || needsAction)
  useEffect(() => {
    if (needsAction) { setOpen(true); return }
    try { const v = localStorage.getItem(key); if (v === '1') setOpen(true); else if (v === '0') setOpen(false) } catch { /* private mode */ }
  }, [key, needsAction])
  const toggle = () => { setOpen((o) => { if (!needsAction) { try { localStorage.setItem(key, o ? '0' : '1') } catch { /* ignore */ } } return !o }) }
  return (
    <section style={{ margin: '14px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <button type="button" onClick={toggle} aria-expanded={open}
          style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', borderRadius: open ? '16px 16px 0 0' : '16px', border: '1px solid var(--pf-border)', background: open ? 'var(--pf-card)' : 'transparent', cursor: 'pointer', textAlign: 'left' }}>
          <span style={{ width: '18px', height: '18px', borderRadius: '50%', border: '1px solid var(--pf-border-strong)', color: 'var(--pf-gold)', display: 'grid', placeItems: 'center', fontSize: '11px', flexShrink: 0, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s ease' }}>›</span>
          <span style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.0625rem', fontWeight: 400, letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>{title}</span>
          {summary && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: open ? 'var(--pf-faint)' : 'var(--pf-muted)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginLeft: 'auto' }}>{summary}</span>}
        </button>
        {action}
      </div>
      {open && (
        <div className="pf-in" style={{ border: '1px solid var(--pf-border)', borderTop: 'none', borderRadius: '0 0 16px 16px', padding: '16px' }}>
          {children}
        </div>
      )}
    </section>
  )
}
