'use client'
// The admin surface's own slim shell — pf design language, separate from both
// the partner dashboard and the onboarding portal. Internal tool: English
// only, no locale switcher, no company pill.
import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { onAuthChange } from '@/lib/auth'
import { ThemeProvider, useTheme } from '@/lib/theme'
import { isAdminEmail } from '@/lib/admin'
import { adminApi } from '@/lib/admin-client'
import { IconButton, Spinner } from '@/components/partner/ui'
import { AdminContext } from './AdminContext'
import { Moon, Sun, LogOut } from 'lucide-react'
import { AdminSidebar, AdminTabBar } from '@/components/admin/AdminNav'
import { useSupportUnread } from '@/lib/support'
import { useRefundsDue } from '@/lib/use-refunds-due'
import { RefundsDueBanner } from '@/components/admin/RefundsDueBanner'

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
  // Bug reports from partners still open: a count on its menu item.
  const [bugs, setBugs] = useState(0)
  useEffect(() => {
    if (loading) return
    const load = () => { adminApi<{ open: number }>('GET', '/api/admin/bugs?count=1').then((r) => setBugs(r.open)).catch(() => {}) }
    load()
    const t = setInterval(load, 120_000)
    window.addEventListener('palmera:bugs', load)
    return () => { clearInterval(t); window.removeEventListener('palmera:bugs', load) }
  }, [loading])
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
      <img loading="lazy" decoding="async" src="/images/brand/palmera-palm-192.png" alt="" width={24} height={24} style={{ objectFit: 'contain' }} />
      {(!collapsed || isMobile) && <>
        <span style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '15px', fontWeight: 600 }}>Palmera</span>
        <span style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-faint)', fontSize: '12px' }}>Admin</span>
      </>}
    </div>
  )

  const ThemeButton = <IconButton onClick={toggleTheme} label="Toggle theme" tone="gold">{theme === 'dark' ? <Moon size={16} strokeWidth={1.75} /> : <Sun size={16} strokeWidth={1.75} />}</IconButton>

  const counts = { refunds: refundsDue.rows.length, messages: unread, bugs }

  return (
    <AdminContext.Provider value={{ email, uid, refundsDue }}>
      <div data-theme={theme} style={{ minHeight: '100vh', background: 'var(--pf-bg)', display: 'flex' }}>
        {!isMobile && <AdminSidebar pathname={pathname} collapsed={collapsed} counts={counts} logo={Logo} email={email} themeButton={ThemeButton} onSignOut={signOut} onToggle={toggleNav} />}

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

          <main className="pf-scroll pf-ambient" style={{ flex: 1, padding: isMobile ? '18px 16px 104px' : '26px 32px 28px', maxWidth: '1440px', width: '100%', margin: '0 auto' }}>
            <RefundsDueBanner rows={refundsDue.rows} total={refundsDue.total} />
            {children}
          </main>
          {isMobile && <AdminTabBar pathname={pathname} counts={counts} />}
        </div>
      </div>
    </AdminContext.Provider>
  )
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <ThemeProvider><Shell>{children}</Shell></ThemeProvider>
}
