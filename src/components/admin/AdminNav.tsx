'use client'
// The admin's map. Screens are grouped by the job you came to do, each group
// under a plain word, so the whole tool is readable from the sidebar alone
// and nothing is reachable only through a link buried in another screen.
import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Home, CircleDollarSign, MessageSquare, Building2, Tags, Truck, Users, Bell, Sparkles, MoreHorizontal, Send, Bug, Gift, LogOut, Star, PanelLeftClose, PanelLeftOpen } from 'lucide-react'

export interface NavItem { href: string; icon: LucideIcon; label: string; under?: string[]; badge?: 'refunds' | 'messages' | 'bugs' }
export const NAV_GROUPS: { label: string | null; items: NavItem[] }[] = [
  { label: null, items: [
    { href: '/admin', icon: Home, label: 'Today' },
  ] },
  { label: 'Operate', items: [
    { href: '/admin/money', icon: CircleDollarSign, label: 'Bookings & money', badge: 'refunds' },
    { href: '/admin/messages', icon: MessageSquare, label: 'Messages', badge: 'messages' },
    { href: '/admin/bugs', icon: Bug, label: 'Bug reports', badge: 'bugs' },
  ] },
  { label: 'Supply', items: [
    { href: '/admin/directory', icon: Building2, label: 'Partners', under: ['/admin/companies'] },
    { href: '/admin/catalogue', icon: Tags, label: 'Listings', under: ['/admin/categories'] },
    { href: '/admin/suppliers', icon: Truck, label: 'Suppliers' },
  ] },
  { label: 'Audience', items: [
    { href: '/admin/app', icon: Users, label: 'Members' },
    { href: '/admin/push', icon: Send, label: 'Push messages' },
    { href: '/admin/reviews', icon: Star, label: 'Reviews' },
    { href: '/admin/rewards', icon: Gift, label: 'Rewards partners' },
  ] },
  { label: 'System', items: [
    { href: '/admin/emails', icon: Bell, label: 'Notifications' },
    { href: '/admin/ai', icon: Sparkles, label: 'AI access' },
  ] },
]
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items)

export const navActive = (item: NavItem, pathname: string) =>
  item.href === '/admin' ? pathname === '/admin'
    : pathname.startsWith(item.href) || (item.under ?? []).some((p) => pathname.startsWith(p))

export interface NavCounts { refunds: number; messages: number; bugs: number }
const countFor = (item: NavItem, c: NavCounts) => item.badge === 'refunds' ? c.refunds : item.badge === 'messages' ? c.messages : item.badge === 'bugs' ? c.bugs : 0

function Count({ n, urgent, floating }: { n: number; urgent: boolean; floating?: boolean }) {
  if (n <= 0) return null
  return (
    <span aria-label={urgent ? `${n} refund(s) not sent` : `${n} unread`} style={{
      ...(floating ? { position: 'absolute', top: '-6px', right: '-10px' } : { marginLeft: 'auto' }),
      minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '999px',
      background: urgent ? 'var(--pf-alert)' : 'var(--pf-gold)', color: urgent ? '#fff' : '#1a1408',
      fontFamily: 'var(--font-sans)', fontSize: '10px', fontWeight: 600, lineHeight: '18px', textAlign: 'center',
    }}>{n > 99 ? '99+' : n}</span>
  )
}

export function AdminSidebar({ pathname, collapsed, counts, logo, email, themeButton, onSignOut, onToggle }: {
  pathname: string; collapsed: boolean; counts: NavCounts
  logo: ReactNode; email: string; themeButton: ReactNode; onSignOut: () => void; onToggle: () => void
}) {
  return (
    <aside className="pf-glass-bar" style={{ width: collapsed ? '68px' : '232px', flexShrink: 0, borderRight: '1px solid var(--pf-border)', padding: collapsed ? '20px 10px' : '20px 14px', position: 'sticky', top: 0, height: '100vh', display: 'flex', flexDirection: 'column', gap: '18px', transition: 'width 0.25s cubic-bezier(0.22,1,0.36,1), padding 0.25s ease', overflow: 'hidden', zIndex: 20 }}>
      <div style={{ padding: collapsed ? 0 : '0 8px', display: 'flex', justifyContent: collapsed ? 'center' : 'flex-start' }}>{logo}</div>
      <nav aria-label="Admin" className="pf-scroll" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
        {NAV_GROUPS.map((g, gi) => (
          <div key={g.label ?? 'top'} style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: gi === 0 ? 0 : collapsed ? '10px' : '16px', paddingTop: gi > 0 && collapsed ? '10px' : 0, borderTop: gi > 0 && collapsed ? '1px solid var(--pf-border)' : 'none' }}>
            {g.label && !collapsed && <div style={{ fontFamily: 'var(--font-display)', fontSize: '11px', fontWeight: 500, color: 'var(--pf-faint)', padding: '0 12px 5px' }}>{g.label}</div>}
            {g.items.map((item) => {
              const active = navActive(item, pathname)
              const n = countFor(item, counts)
              return (
                <Link key={item.href} href={item.href} title={collapsed ? item.label : undefined} aria-current={active ? 'page' : undefined}
                  className="pf-navpill" data-active={active ? 'true' : 'false'} style={{
                    display: 'flex', alignItems: 'center', gap: collapsed ? 0 : '10px', justifyContent: collapsed ? 'center' : 'flex-start',
                    padding: collapsed ? '10px 0' : '8px 12px', borderRadius: '10px', textDecoration: 'none',
                    color: active ? 'var(--pf-head)' : 'var(--pf-muted)',
                  }}>
                  <span style={{ lineHeight: 0, width: '18px', display: 'grid', placeItems: 'center', flexShrink: 0, position: 'relative', color: active ? 'var(--pf-gold)' : 'inherit' }}>
                    <item.icon size={16} strokeWidth={1.75} />{collapsed && <Count n={n} urgent={item.badge === 'refunds'} floating />}
                  </span>
                  {!collapsed && <span style={{ fontFamily: 'var(--font-display)', fontSize: '13.5px', fontWeight: active ? 600 : 400, whiteSpace: 'nowrap' }}>{item.label}</span>}
                  {!collapsed && <Count n={n} urgent={item.badge === 'refunds'} />}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>
      <div style={{ paddingTop: '14px', borderTop: '1px solid var(--pf-border)', display: 'flex', flexDirection: 'column', gap: '10px', alignItems: collapsed ? 'center' : 'stretch' }}>
        {!collapsed && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '0 4px' }} title={email}>{email}</span>}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexDirection: collapsed ? 'column' : 'row' }}>
          {themeButton}
          <button onClick={onSignOut} title="Sign out" aria-label="Sign out" style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '36px', background: 'transparent', border: 'none', padding: '0 4px', cursor: 'pointer', color: 'var(--pf-faint)', fontFamily: 'var(--font-display)', fontSize: '12.5px' }}>
            <LogOut size={14} strokeWidth={1.75} /> {!collapsed && 'Sign out'}
          </button>
          <button onClick={onToggle} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} title={collapsed ? 'Expand' : 'Collapse'}
            style={{ marginLeft: collapsed ? 0 : 'auto', width: '36px', height: '36px', padding: 0, borderRadius: '10px', border: 'none', background: 'transparent', color: 'var(--pf-faint)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
            {collapsed ? <PanelLeftOpen size={16} strokeWidth={1.75} /> : <PanelLeftClose size={16} strokeWidth={1.75} />}
          </button>
        </div>
      </div>
    </aside>
  )
}

/** Phone: four everyday screens in the bar, the rest one tap away under More,
 *  listed in the same groups as the desktop sidebar. */
const BAR = ['/admin', '/admin/money', '/admin/directory', '/admin/messages']
export function AdminTabBar({ pathname, counts }: { pathname: string; counts: NavCounts }) {
  const [open, setOpen] = useState(false)
  useEffect(() => { setOpen(false) }, [pathname])
  const bar = BAR.map((h) => NAV_ITEMS.find((i) => i.href === h)!)
  const rest = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !BAR.includes(i.href)) })).filter((g) => g.items.length > 0)
  const activeIndex = bar.findIndex((i) => navActive(i, pathname))
  const index = open || activeIndex < 0 ? bar.length : activeIndex
  const tab = { flex: 1, minHeight: '48px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '4px', textDecoration: 'none', borderRadius: '999px' } as const
  return (
    <>
      {open && (
        <>
          <div onClick={() => setOpen(false)} aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 28, background: 'rgba(2,4,9,0.55)' }} />
          <div role="dialog" aria-label="More screens" className="pf-glass" style={{ position: 'fixed', left: '14px', right: '14px', bottom: 'calc(78px + env(safe-area-inset-bottom, 0px))', zIndex: 29, borderRadius: '20px', padding: '10px', background: 'var(--pf-card-solid)', animation: 'pfIn 0.2s ease' }}>
            {rest.map((g) => (
              <div key={g.label} style={{ padding: '6px 0' }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: '11px', fontWeight: 500, color: 'var(--pf-faint)', padding: '0 12px 4px' }}>{g.label}</div>
                {g.items.map((item) => {
                  const active = navActive(item, pathname)
                  return (
                    <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined} style={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: '46px', padding: '0 12px', borderRadius: '12px', textDecoration: 'none', color: active ? 'var(--pf-gold)' : 'var(--pf-text)', background: active ? 'var(--pf-gold-soft)' : 'transparent' }}>
                      <item.icon size={17} strokeWidth={1.75} />
                      <span style={{ fontFamily: 'var(--font-display)', fontSize: '14.5px', fontWeight: active ? 600 : 400 }}>{item.label}</span>
                    </Link>
                  )
                })}
              </div>
            ))}
          </div>
        </>
      )}
      <nav aria-label="Admin" className="pf-tabbar" style={{ ['--n' as string]: bar.length + 1, ['--i' as string]: index }}>
        {bar.map((item) => {
          const active = !open && navActive(item, pathname)
          return (
            <Link key={item.href} href={item.href} aria-label={item.label} data-active={active ? 'true' : 'false'} style={{ ...tab, color: active ? 'var(--pf-gold)' : 'var(--pf-faint)' }}>
              <span style={{ position: 'relative', lineHeight: 0 }}><item.icon size={18} strokeWidth={1.75} /><Count n={countFor(item, counts)} urgent={item.badge === 'refunds'} floating /></span>
              <span className="pf-tablabel" style={{ fontFamily: 'var(--font-display)', fontSize: '10.5px' }}>{item.href === '/admin/money' ? 'Money' : item.label}</span>
            </Link>
          )
        })}
        <a href="#more" role="button" aria-expanded={open} aria-label="More screens" onClick={(e) => { e.preventDefault(); setOpen((o) => !o) }}
          style={{ ...tab, cursor: 'pointer', color: index === bar.length ? 'var(--pf-gold)' : 'var(--pf-faint)' }}>
          <span style={{ lineHeight: 0 }}><MoreHorizontal size={18} strokeWidth={1.75} /></span>
          <span className="pf-tablabel" style={{ fontFamily: 'var(--font-display)', fontSize: '10.5px' }}>More</span>
        </a>
      </nav>
    </>
  )
}
