'use client'
import Link from 'next/link'
// The admin surface's own slim shell — pf design language, separate from both
// the partner dashboard and the onboarding portal. Internal tool: English
// only, no locale switcher, no company pill.
import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { onAuthChange } from '@/lib/auth'
import { ThemeProvider, useTheme } from '@/lib/theme'
import { isAdminEmail } from '@/lib/admin'
import { Chip, IconButton, Spinner } from '@/components/partner/ui'
import { AdminContext } from './AdminContext'
import { LayoutDashboard, Smartphone, CircleDollarSign, Building2, Tags, MessageSquare, Sparkles, Moon, Sun, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useSupportUnread } from '@/lib/support'
import { useRefundsDue } from '@/lib/use-refunds-due'
import { RefundsDueBanner } from '@/components/admin/RefundsDueBanner'

const NAV = [
  { href: '/admin', icon: LayoutDashboard, label: 'Overview' },
  { href: '/admin/money', icon: CircleDollarSign, label: 'Money' },
  { href: '/admin/directory', icon: Building2, label: 'Partners' },
  { href: '/admin/catalogue', icon: Tags, label: 'Catalogue' },
  { href: '/admin/app', icon: Smartphone, label: 'Members' },
  { href: '/admin/messages', icon: MessageSquare, label: 'Messages' },
  { href: '/admin/ai', icon: Sparkles, label: 'AI' },
] as const
/** Routes that live under a tab without being its href. */
const UNDER: Record<string, string[]> = {
  '/admin/directory': ['/admin/companies', '/admin/suppliers'],
  '/admin/catalogue': ['/admin/categories'],
  '/admin': ['/admin/emails'],
}
const tabActive = (href: string, pathname: string) =>
  href === '/admin' ? (pathname === '/admin' || (UNDER['/admin'] ?? []).some((p) => pathname.startsWith(p)))
    : pathname.startsWith(href) || (UNDER[href] ?? []).some((p) => pathname.startsWith(p))

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { theme, toggle: toggleTheme } = useTheme()
  const [email, setEmail] = useState('')
  const [uid, setUid] = useState('')
  const [loading, setLoading] = useState(true)
  const [isMobile, setIsMobile] = useState(false)
  // Collapsed = a 68px icon rail; the whole width goes to the content.
  const [collapsed, setCollapsed] = useState(false)
  // Members waiting on a support reply — a count on the Messages item.
  const unread = useSupportUnread()
  // Refunds that have not reached the guest — a banner on every page and a
  // count on Money, until each one is marked as sent. Starts once we know
  // this is an admin (the queries are admin-only).
  const refundsDue = useRefundsDue(!loading)
  useEffect(() => { setCollapsed(localStorage.getItem('palmera.admin.nav') === 'collapsed') }, [])
  const toggleNav = () => setCollapsed((c) => { localStorage.setItem('palmera.admin.nav', c ? 'open' : 'collapsed'); return !c })

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 900)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  useEffect(() => {
    const unsub = onAuthChange((user) => {
      if (!user) { router.replace('/dashboard'); return }
      // Non-admins get a real destination, not a silent spinner.
      if (!isAdminEmail(user.email)) { router.replace('/dashboard/home'); return }
      setEmail(user.email || ''); setUid(user.uid)
      setLoading(false)
    })
    return () => unsub()
  }, [router])

  const signOut = async () => {
    const { logOut } = await import('@/lib/auth')
    await logOut()
    router.push('/dashboard')
  }

  if (loading) return (
    <div data-theme={theme} style={{ minHeight: '100vh', background: 'var(--pf-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Spinner />
    </div>
  )

  const Logo = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
      <img loading="lazy" decoding="async" src="/images/PALMERA_cracked.png" alt="" width={24} height={24} style={{ objectFit: 'contain' }} />
      {(!collapsed || isMobile) && <>
        <span style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '14px', letterSpacing: '0.12em' }}>PALMERA</span>
        <Chip tone="gold">Admin</Chip>
      </>}
    </div>
  )

  const ThemeButton = <IconButton onClick={toggleTheme} label="Toggle theme" tone="gold">{theme === 'dark' ? <Moon size={16} strokeWidth={1.75} /> : <Sun size={16} strokeWidth={1.75} />}</IconButton>

  const navLink = (item: typeof NAV[number], mobile = false) => {
    // Company detail pages belong to the Directory's world.
    const active = tabActive(item.href, pathname)
    const count = item.href === '/admin/messages' ? unread : item.href === '/admin/money' ? refundsDue.rows.length : 0
    const urgent = item.href === '/admin/money'
    const badge = count > 0
      ? <span aria-label={urgent ? `${count} refund(s) not sent` : `${count} unread`} style={{ position: 'absolute', top: '-6px', right: '-10px', minWidth: '16px', height: '16px', padding: '0 4px', borderRadius: '999px', background: urgent ? 'var(--pf-alert)' : 'var(--pf-gold)', color: urgent ? '#fff' : '#1a1408', fontFamily: 'var(--font-sans)', fontSize: '9.5px', fontWeight: 600, lineHeight: '16px', textAlign: 'center' }}>{count > 99 ? '99+' : count}</span>
      : null
    if (mobile) return (
      // Bottom tab bar (same pattern as the partner shell) — ≥44px targets.
      <Link key={item.href} href={item.href} aria-label={item.label} data-active={active ? 'true' : 'false'} style={{ flex: 1, minHeight: '48px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '4px', textDecoration: 'none', borderRadius: '999px', color: active ? 'var(--pf-gold)' : 'var(--pf-faint)' }}>
        <span style={{ position: 'relative', lineHeight: 0 }}><item.icon size={18} strokeWidth={1.75} />{badge}</span>
        <span className="pf-tablabel" style={{ fontFamily: 'var(--font-sans)', fontSize: '10px', letterSpacing: '0.04em' }}>{item.label}</span>
      </Link>
    )
    return (
      <Link key={item.href} href={item.href} title={collapsed ? item.label : undefined} style={{
        display: 'flex', alignItems: 'center', gap: collapsed ? 0 : '11px',
        justifyContent: collapsed ? 'center' : 'flex-start',
        padding: collapsed ? '11px 0' : '10px 14px', borderRadius: '999px', textDecoration: 'none',
        color: active ? 'var(--pf-gold)' : 'var(--pf-faint)',
      }} className="pf-navpill" data-active={active ? 'true' : 'false'}>
        <span style={{ lineHeight: 0, width: '18px', display: 'grid', placeItems: 'center', flexShrink: 0, position: 'relative' }}><item.icon size={15} strokeWidth={1.75} />{collapsed && badge}</span>
        {!collapsed && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>{item.label}</span>}
        {!collapsed && count > 0 && <span style={{ marginLeft: 'auto', minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '999px', background: urgent ? 'var(--pf-alert)' : 'var(--pf-gold)', color: urgent ? '#fff' : '#1a1408', fontFamily: 'var(--font-sans)', fontSize: '10px', fontWeight: 600, lineHeight: '18px', textAlign: 'center' }}>{count > 99 ? '99+' : count}</span>}
      </Link>
    )
  }

  return (
    <AdminContext.Provider value={{ email, uid, refundsDue }}>
      <div data-theme={theme} style={{ minHeight: '100vh', background: 'var(--pf-bg)', display: 'flex' }}>
        {!isMobile && (
          <aside className="pf-glass-bar" style={{ width: collapsed ? '68px' : '236px', flexShrink: 0, borderRight: '1px solid var(--pf-border)', padding: collapsed ? '22px 10px' : '22px 16px', position: 'sticky', top: 0, height: '100vh', display: 'flex', flexDirection: 'column', gap: '20px', transition: 'width 0.25s cubic-bezier(0.22,1,0.36,1), padding 0.25s ease', overflow: 'hidden', zIndex: 20 }}>
            <div style={{ padding: collapsed ? 0 : '0 6px', display: 'flex', justifyContent: collapsed ? 'center' : 'flex-start' }}>{Logo}</div>
            <nav style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>{NAV.map(n => navLink(n, false))}</nav>
            <div style={{ marginTop: 'auto', paddingTop: '16px', borderTop: '1px solid var(--pf-border)', display: 'flex', flexDirection: 'column', gap: '12px', alignItems: collapsed ? 'center' : 'stretch' }}>
              {!collapsed && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)', wordBreak: 'break-all' }}>{email}</span>}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexDirection: collapsed ? 'column' : 'row' }}>
                {ThemeButton}
                <button onClick={signOut} title="Sign out" style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '11.5px', letterSpacing: '0.04em' }}>
                  <LogOut size={14} strokeWidth={1.75} /> {!collapsed && 'Sign out'}
                </button>
              </div>
              {/* Collapse toggle — reclaim the full width for the content. */}
              <button onClick={toggleNav} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
                style={{ width: collapsed ? '40px' : '100%', height: '40px', padding: 0, borderRadius: '10px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-faint)', cursor: 'pointer', lineHeight: 0 }}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', lineHeight: 0 }}>{collapsed ? <PanelLeftOpen size={15} strokeWidth={1.75} /> : <PanelLeftClose size={15} strokeWidth={1.75} />}</span>
              </button>
            </div>
          </aside>
        )}

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {isMobile && (
            <header className="pf-glass-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px 18px', borderBottom: '1px solid var(--pf-border)', position: 'sticky', top: 0, zIndex: 20 }}>
              {Logo}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {ThemeButton}
                <IconButton onClick={signOut} label="Sign out"><LogOut size={16} strokeWidth={1.75} /></IconButton>
              </div>
            </header>
          )}

          <main className="pf-scroll pf-ambient" style={{ flex: 1, padding: isMobile ? '20px 18px 104px' : '30px 38px 52px', maxWidth: '1440px', width: '100%', margin: '0 auto' }}>
            <RefundsDueBanner rows={refundsDue.rows} total={refundsDue.total} />
            {children}
          </main>
          {isMobile && (
            <nav aria-label="Admin" className="pf-tabbar" style={{ ['--n' as string]: NAV.length, ['--i' as string]: Math.max(0, NAV.findIndex(item => tabActive(item.href, pathname))) }}>
              {NAV.map(n => navLink(n, true))}
            </nav>
          )}
        </div>
      </div>
    </AdminContext.Provider>
  )
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <ThemeProvider><Shell>{children}</Shell></ThemeProvider>
}
