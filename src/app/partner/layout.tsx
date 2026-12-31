'use client'
import { SCAN_ONLY_ROLES } from '@/lib/schema'
import { rememberLocale } from '@/lib/use-locale'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { onAuthChange, needsEmailVerification } from '@/lib/auth'
import VerifyEmailGate from '@/components/dashboard/VerifyEmailGate'
import { ThemeProvider, useTheme } from '@/lib/theme'
import { getProvider, ensureGraduated, getCompanies, getCompany, getTeamMemberships, getCompanyAdmin, subscribeBookingsByCompany, updateProvider } from '@/lib/firestore'
import Tour from '@/components/partner/Tour'
import { track } from '@/lib/ga'
import type { Booking, Company, Provider, TeamRole } from '@/lib/schema'
import { PartnerContext } from './PartnerContext'
import { t, type Locale } from './i18n'
import { IconButton, PrimaryButton, Spinner } from '@/components/partner/ui'
import { isAdminEmail } from '@/lib/admin'
import BugReport from '@/components/partner/BugReport'
import { House, CalendarDays, Wallet, LayoutGrid, ShoppingBasket, Users, Megaphone, Sparkles, Settings, History, Moon, Sun, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react'

const STORE_KEY = 'palmera.partner.companyId'

const VIEW_AS_KEY = 'palmera.viewAs'
/** An amendment opened from an email, kept while the partner signs in. */
const AFTER_LOGIN = 'palmera.afterLogin', AMENDMENT = '/partner/agreement/amendment/'
const NAV = [
  { href: '/partner', icon: House, key: 'nav_home' },
  { href: '/partner/reservations', icon: CalendarDays, key: 'nav_res' },
  { href: '/partner/earnings', icon: Wallet, key: 'nav_earn' },
  { href: '/partner/listings', icon: LayoutGrid, key: 'nav_list' },
  { href: '/partner/marketplace', icon: ShoppingBasket, key: 'nav_market' },
  // Messages hidden from nav until customer chat routing is figured out
  // (Jordan, Dashboard Time call 2026-08-19). Page stays routable directly.
  // { href: '/partner/messages', icon: MessageCircle, key: 'nav_msg' },
  { href: '/partner/push', icon: Megaphone, key: 'nav_push' },
  { href: '/partner/team', icon: Users, key: 'nav_team' },
  // On a phone it opens from Team: the bar has no room for a ninth tab.
  { href: '/partner/activity', icon: History, key: 'nav_activity' },
  { href: '/partner/ai', icon: Sparkles, key: 'nav_ai' },
  { href: '/partner/settings', icon: Settings, key: 'nav_set' },
] as const

// What each role may open. Enforced again by the Firestore rules: hiding a
// tab is the courtesy, the rules are the lock.
/** The tabs the owner may switch for Managers (Dec 21 #59). Settings, money
 *  settings, AI access and the marketplace stay with the owner and Admins. */
const MANAGER_CHOICES = ['/partner/reservations', '/partner/earnings', '/partner/listings', '/partner/team']
const MANAGER_DEFAULT = ['/partner/reservations', '/partner/listings', '/partner/team']
const ROLE_PAGES: Record<TeamRole, readonly string[]> = {
  owner: NAV.map((n) => n.href),
  // Marketplace orders are billed to the owner's account, so they stay with the owner.
  admin: ['/partner', '/partner/reservations', '/partner/earnings', '/partner/listings', '/partner/team', '/partner/activity', '/partner/ai', '/partner/settings'],
  manager: ['/partner', ...MANAGER_DEFAULT, '/partner/activity'],
  door: [],
  bartender: [],
  waiter: [],
}

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { theme, toggle: toggleTheme } = useTheme()
  // `me` is who is signed in. `uid` (below) is the OWNER of the selected
  // business: every page queries and writes on the owner's behalf, so a team
  // member sees the same data the owner does, within what their role allows.
  const [me, setMe] = useState('')
  const [roles, setRoles] = useState<Record<string, TeamRole>>({})
  const [email, setEmail] = useState('')
  const [provider, setProvider] = useState<Provider | null>(null)
  const [companies, setCompanies] = useState<Company[]>([])
  const [companyId, setCompanyIdState] = useState('')
  const [locale, setLocaleState] = useState<Locale>('fr')
  const [loading, setLoading] = useState(true)
  const [unverified, setUnverified] = useState(false)
  const [failed, setFailed] = useState(false)
  // A Palmera admin looking at this business as its owner.
  const [viewAs, setViewAs] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [pendingCount, setPendingCount] = useState(0)
  // Collapsed = icon rail; full width for the content. Remembered per device.
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => { setCollapsed(localStorage.getItem('palmera.partner.nav') === 'collapsed') }, [])
  // Guided tour: once per partner (providers.tourCompletedAt, with a device
  // flag as a fallback when the write fails), replayable from Settings › Help.
  const [tourOpen, setTourOpen] = useState(false)
  const startTour = () => setTourOpen(true)
  const closeTour = async (done: boolean) => {
    setTourOpen(false)
    track('partner_tour', { outcome: done ? 'completed' : 'skipped' })
    if (!me) return
    try { localStorage.setItem(`palmera.partner.tour.${me}`, done ? 'done' : 'skipped') } catch { /* private mode */ }
    if (provider && !provider.tourCompletedAt) {
      const at = new Date()
      setProvider({ ...provider, tourCompletedAt: at })
      try { await updateProvider(me, { tourCompletedAt: at }) } catch { /* the device flag covers it */ }
    }
  }
  useEffect(() => {
    if (loading || viewAs || !me || !provider || provider.tourCompletedAt) return
    let seen = false
    try { seen = !!localStorage.getItem(`palmera.partner.tour.${me}`) } catch { /* ignore */ }
    if (seen) return
    const id = setTimeout(() => setTourOpen(true), 900)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, me, provider?.tourCompletedAt])
  const toggleNav = () => setCollapsed(c => { localStorage.setItem('palmera.partner.nav', c ? 'open' : 'collapsed'); return !c })

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 900)
    check()
    window.addEventListener('resize', check)
    const m = document.cookie.match(/locale=([^;]+)/)
    if (m && (m[1] === 'fr' || m[1] === 'en')) setLocaleState(m[1])
    return () => window.removeEventListener('resize', check)
  }, [])

  // The businesses this person may open: the ones they own (once graduated)
  // plus the ones they are on the team of as Admin or Manager.
  const loadAccess = async (user: { uid: string; email?: string | null; emailVerified?: boolean }) => {
    const [p0, own, team] = await Promise.all([getProvider(user.uid), getCompanies(user.uid), getTeamMemberships(user)])
    const p = await ensureGraduated(user.uid, p0)
    const graduated = p?.onboardingStage === 'complete' && own.length > 0
    const mine = graduated ? own : []
    const r: Record<string, TeamRole> = {}
    mine.forEach((c) => { r[c.id!] = 'owner' })
    const managed = team.filter((m) => !SCAN_ONLY_ROLES.includes(m.role) && !r[m.companyId])
    const theirs = (await Promise.all(managed.map((m) => getCompany(m.companyId).catch((e) => { if (e?.code === 'permission-denied') return null; throw e }))))
      .filter((c): c is Company => !!c)
    managed.forEach((m) => { if (theirs.some((c) => c.id === m.companyId)) r[m.companyId] = m.role })
    return { p, all: [...mine, ...theirs], roles: r, doorOnly: team.length > 0 }
  }

  useEffect(() => {
    const unsub = onAuthChange(async user => {
      if (!user) {
        localStorage.removeItem('palmera.role')
        if (window.location.pathname.startsWith(AMENDMENT)) sessionStorage.setItem(AFTER_LOGIN, window.location.pathname)
        router.replace('/dashboard'); return
      }
      if (isAdminEmail(user.email)) {
        // "View as partner": an admin opens one business exactly as its owner
        // sees it. Asked for with ?as=<companyId>, kept for this tab only.
        const asked = new URLSearchParams(window.location.search).get('as')
        if (asked) sessionStorage.setItem(VIEW_AS_KEY, asked)
        const as = sessionStorage.getItem(VIEW_AS_KEY)
        const co = as && /^[A-Za-z0-9_-]{4,60}$/.test(as) ? await getCompany(as).catch(() => null) : null
        if (!co?.providerId) { sessionStorage.removeItem(VIEW_AS_KEY); router.replace('/admin'); return }
        const owner = await getProvider(co.providerId).catch(() => null)
        setViewAs(true); setMe(co.providerId); setEmail(owner?.email || '')
        setProvider(owner); setCompanies([co]); setRoles({ [co.id!]: 'owner' }); setCompanyIdState(co.id!)
        setUnverified(false); setLoading(false)
        return
      }
      setMe(user.uid); setEmail(user.email || '')
      // Email verification gate — accounts created after the cutoff must
      // confirm their address before they see anything.
      if (needsEmailVerification(user)) { setUnverified(true); setLoading(false); return }
      setUnverified(false)
      // A read that failed is not "no access": say so and offer to retry,
      // instead of sending a team member away (Jordan, Dec 28 #96).
      const access = await loadAccess(user).catch((e) => { console.error('dashboard access failed:', e); return null })
      if (!access) { setFailed(true); setLoading(false); return }
      const { p, all, roles: r, doorOnly } = access
      // GRADUATION GATE (mirror of the /dashboard guard): the dashboard is for
      // partners who have finished onboarding by publishing a listing, and for
      // their team. Door staff have their own surface; anyone else belongs
      // back in the onboarding portal.
      if (all.length === 0) { localStorage.removeItem('palmera.role'); router.replace(doorOnly ? '/door' : window.location.pathname.startsWith(AMENDMENT) ? window.location.pathname.replace(AMENDMENT, '/dashboard/amendment/') : '/dashboard/home'); return }
      // Remembered on-device: /dashboard uses this to skip its own render
      // entirely for graduated partners (kills the onboarding flash).
      localStorage.setItem('palmera.role', 'partner')
      setProvider(p); setCompanies(all); setRoles(r)
      const next = sessionStorage.getItem(AFTER_LOGIN)
      if (next) { sessionStorage.removeItem(AFTER_LOGIN); router.replace(next) }
      const stored = typeof window !== 'undefined' ? localStorage.getItem(STORE_KEY) : null
      setCompanyIdState(all.some(c => c.id === stored) ? stored! : all[0].id!)
      setLoading(false)
    })
    return () => unsub()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router])

  const selected = companies.find(c => c.id === companyId) || companies[0] || null
  const uid = selected?.providerId || me
  const role: TeamRole = (selected?.id && roles[selected.id]) || 'owner'
  const allowed = role === 'manager' && Array.isArray(selected?.managerPages)
    ? ['/partner', ...MANAGER_CHOICES.filter((h) => selected!.managerPages!.includes(h)), '/partner/activity']
    : ROLE_PAGES[role]
  // A page this role may not open sends them home (the rules would refuse the data anyway).
  useEffect(() => {
    if (loading || unverified || !selected) return
    const tab = NAV.find((n) => n.href !== '/partner' && pathname.startsWith(n.href))?.href
    const ownerOnly = ['/partner/agreement', '/partner/bills', '/partner/push', '/partner/clients', '/partner/codes'].some((h) => pathname.startsWith(h))
    if ((tab && !allowed.includes(tab)) || (ownerOnly && role !== 'owner')) router.replace('/partner')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, unverified, pathname, role, selected?.id])

  // Whether this business pays its commission at cash-out. Read with the
  // bookings, so an amount never changes under someone's eyes.
  const [cashout, setCashout] = useState<{ id: string; on: boolean } | null>(null)
  const cashoutId = selected?.id
  useEffect(() => {
    if (loading || !cashoutId) return
    let live = true
    const done = (on: boolean) => { if (live) setCashout({ id: cashoutId, on }) }
    if (role !== 'owner' && role !== 'admin') done(false)
    else getCompanyAdmin(cashoutId).then((a) => done(a?.commissionAtCashout === true), () => done(false))
    return () => { live = false }
  }, [loading, cashoutId, role])

  const setCompanyId = (id: string) => {
    setCompanyIdState(id)
    localStorage.setItem(STORE_KEY, id)
    setSwitcherOpen(false)
  }

  const [bookings, setBookings] = useState<Booking[]>([])
  const [bookingsLoaded, setBookingsLoaded] = useState(false)
  useEffect(() => {
    if (!uid || !companyId) return
    setBookingsLoaded(false)
    // The one live bookings subscription for the whole partner surface:
    // powers the nav badge AND every page that reads usePartner().bookings.
    const unsub = subscribeBookingsByCompany(uid, companyId, (bs) => {
      setBookings(bs); setBookingsLoaded(true)
      setPendingCount(bs.filter((b) => b.status === 'pending' && b.confirmationType !== 'instant').length)
    })
    return () => unsub()
  }, [uid, companyId])

  const refresh = async () => {
    if (!me) return
    const { p, all, roles: r } = await loadAccess({ uid: me, email, emailVerified: true })
    setProvider(p); setCompanies(all); setRoles(r)
  }
  // Emails and WhatsApp to this partner follow the language their dashboard
  // opens in, unless they chose one in Settings (notify.ts partnerLang).
  useEffect(() => {
    if (loading || viewAs || !me || !provider || me !== uid) return
    if (provider.deviceLang === locale) return
    updateProvider(me, { deviceLang: locale }).then(() => setProvider((p) => (p ? { ...p, deviceLang: locale } : p))).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, viewAs, me, uid, locale, provider?.deviceLang])
  const setLocale = (l: Locale) => {
    setLocaleState(l)
    rememberLocale(l)
  }

  const signOut = async () => {
    localStorage.removeItem('palmera.role')
    const { logOut } = await import('@/lib/auth')
    await logOut()
    router.push('/dashboard')
  }

  if (unverified) return <div data-theme={theme}><VerifyEmailGate email={email} onVerified={() => window.location.reload()} /></div>

  if (failed) return (
    <div data-theme={theme} role="alert" style={{ minHeight: '100vh', background: 'var(--pf-bg)', display: 'grid', placeContent: 'center', justifyItems: 'center', gap: '16px', padding: '24px', textAlign: 'center', fontFamily: 'var(--font-sans)', color: 'var(--pf-text)' }}>
      {t(locale, 'load_failed')}
      <PrimaryButton onClick={() => window.location.reload()}>{t(locale, 'load_retry')}</PrimaryButton>
    </div>
  )

  if (loading) return (
    <div data-theme={theme} style={{ minHeight: '100vh', background: 'var(--pf-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Spinner />
    </div>
  )

  const company = selected
  const nav = NAV.filter((n) => allowed.includes(n.href))
  const tabs = nav.filter((n) => n.href !== '/partner/activity')
  const L = (k: string) => t(locale, k)
  const initial = (company?.name || '?').trim().charAt(0).toUpperCase()

  const LocaleToggle = (
    <div role="group" aria-label={locale === 'fr' ? 'Langue' : 'Language'} data-tour="locale" style={{ display: 'flex', border: '1px solid var(--pf-border)', borderRadius: '10px', overflow: 'hidden', height: '40px' }}>
      {(['fr', 'en'] as const).map(l => (
        <button key={l} onClick={() => setLocale(l)} aria-pressed={locale === l} style={{ padding: '0 12px', minWidth: '40px', background: locale === l ? 'var(--pf-card)' : 'transparent', border: 'none', color: locale === l ? 'var(--pf-gold)' : 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '11px', letterSpacing: '0.06em', cursor: 'pointer' }}>{l.toUpperCase()}</button>
      ))}
    </div>
  )

  // Always opens the sheet — with one company it's how you ADD another.
  const CompanyPill = (
    <button onClick={() => setSwitcherOpen(true)} data-tour="company"
      style={{ display: 'flex', alignItems: 'center', gap: '10px', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}>
      <span style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'var(--pf-green-soft)', color: 'var(--pf-gold)', display: 'grid', placeItems: 'center', fontFamily: 'var(--font-display)', fontSize: '15px', flexShrink: 0, overflow: 'hidden' }}>
        {company?.logo ? <img loading="lazy" decoding="async" src={company.logo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initial}
      </span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '13.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{company?.name || 'Company'}</span>
        <span style={{ display: 'block', fontFamily: 'var(--font-sans)', color: 'var(--pf-faint)', fontSize: '10.5px', textTransform: 'capitalize' }}>{company?.city || '—'}</span>
      </span>
      <span style={{ color: 'var(--pf-faint)', fontSize: '11px' }}>⌄</span>
    </button>
  )

  const navLink = (item: typeof NAV[number], mobile: boolean) => {
    const active = pathname === item.href
    const iconOnly = !mobile && collapsed
    return (
      <Link key={item.href} href={item.href} data-tour={item.key} title={iconOnly ? L(item.key) : undefined} aria-label={mobile || iconOnly ? L(item.key) : undefined} style={{
        display: 'flex', alignItems: 'center', gap: mobile || iconOnly ? 0 : '11px',
        flexDirection: mobile ? 'column' : 'row',
        justifyContent: mobile || iconOnly ? 'center' : 'flex-start',
        padding: mobile ? '8px 4px 7px' : iconOnly ? '11px 0' : '10px 14px', borderRadius: mobile ? '999px' : '999px',
        textDecoration: 'none', flex: mobile ? 1 : undefined, minHeight: mobile ? '48px' : undefined,
        color: active ? 'var(--pf-gold)' : 'var(--pf-faint)',
      }} className={mobile ? undefined : 'pf-navpill'} data-active={active ? 'true' : 'false'}>
        {/* Fixed-width icon slot — the glyphs have different natural widths,
            so without this the labels would still start at ragged x positions. */}
        <span style={{ lineHeight: 0, position: 'relative', width: mobile ? undefined : '18px', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <item.icon size={mobile ? 17 : 15} strokeWidth={1.75} />
          {/* Attention badge — the partner learns they're needed WITHOUT visiting the tab. */}
          {item.key === 'nav_res' && pendingCount > 0 && (mobile || collapsed) && (
            <span style={{ position: 'absolute', top: '-4px', right: '-8px', minWidth: '14px', height: '14px', borderRadius: '999px', background: 'var(--pf-gold)', color: '#0a0e18', fontSize: '10px', fontFamily: 'var(--font-sans)', display: 'grid', placeItems: 'center', padding: '0 3px', lineHeight: 1 }}>{pendingCount}</span>
          )}
        </span>
        {!iconOnly && <span className={mobile ? 'pf-tablabel' : undefined} style={{ fontFamily: 'var(--font-sans)', fontSize: mobile ? '9.5px' : '12.5px', letterSpacing: '0.04em', marginTop: mobile ? '4px' : 0 }}>{L(item.key)}</span>}
        {item.key === 'nav_res' && pendingCount > 0 && !mobile && !collapsed && (
          <span style={{ marginLeft: 'auto', minWidth: '18px', height: '18px', borderRadius: '999px', background: 'var(--pf-gold)', color: '#0a0e18', fontSize: '10px', fontFamily: 'var(--font-sans)', display: 'grid', placeItems: 'center', padding: '0 5px' }}>{pendingCount}</span>
        )}
      </Link>
    )
  }

  return (
    <PartnerContext.Provider value={{ uid, me, role, email, provider, companies, company, bookings, bookingsLoaded: bookingsLoaded && cashout?.id === company?.id, atCashout: cashout?.id === company?.id && !!cashout?.on, setCompanyId, locale, setLocale, refresh, startTour }}>
      <div data-theme={theme} style={{ minHeight: '100vh', background: 'var(--pf-bg)', display: 'flex' }}>
        {!isMobile && (
          <aside className="pf-glass-bar" style={{ width: collapsed ? '68px' : '236px', flexShrink: 0, borderRight: '1px solid var(--pf-border)', padding: collapsed ? '22px 10px' : '22px 16px', position: 'sticky', top: 0, height: '100vh', display: 'flex', flexDirection: 'column', gap: '20px', transition: 'width 0.25s cubic-bezier(0.22,1,0.36,1), padding 0.25s ease', overflow: 'hidden', zIndex: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', padding: collapsed ? 0 : '0 6px', justifyContent: collapsed ? 'center' : 'flex-start' }}>
              <img loading="lazy" decoding="async" src="/images/brand/palmera-palm-192.png" alt="" width={24} height={24} style={{ objectFit: 'contain' }} />
              {!collapsed && <span style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '14px', letterSpacing: '0.12em' }}>PALMERA</span>}
            </div>
            <nav style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>{nav.map(n => navLink(n, false))}</nav>
            <div style={{ marginTop: 'auto', paddingTop: '16px', borderTop: '1px solid var(--pf-border)', display: 'flex', flexDirection: 'column', gap: '14px', alignItems: collapsed ? 'center' : 'stretch' }}>
              {!collapsed && CompanyPill}
              <BugReport locale={locale} companyId={selected?.id} role={role} variant={collapsed ? 'icon' : 'row'} />
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexDirection: collapsed ? 'column' : 'row', justifyContent: 'space-between' }}>
                {!collapsed && LocaleToggle}
                <div style={{ display: 'flex', gap: '8px', flexDirection: collapsed ? 'column' : 'row' }}>
                  <IconButton onClick={toggleTheme} label={L('theme_toggle')} tone="gold">{theme === 'dark' ? <Moon size={16} strokeWidth={1.75} /> : <Sun size={16} strokeWidth={1.75} />}</IconButton>
                  <IconButton onClick={signOut} label={L('signout')}><LogOut size={16} strokeWidth={1.75} /></IconButton>
                </div>
              </div>
              <button onClick={toggleNav} aria-label={L(collapsed ? 'nav_expand' : 'nav_collapse')}
                style={{ width: collapsed ? '40px' : '100%', height: '40px', padding: 0, borderRadius: '10px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-faint)', cursor: 'pointer', lineHeight: 0 }}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', lineHeight: 0 }}>{collapsed ? <PanelLeftOpen size={15} strokeWidth={1.75} /> : <PanelLeftClose size={15} strokeWidth={1.75} />}</span>
              </button>
            </div>
          </aside>
        )}

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {/* Desktop has NO top bar — the rail carries language, theme and
              sign-out, and the content gets the full height. Mobile keeps a
              compact header (company pill + controls). */}
          {isMobile && (
            <header className="pf-glass-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 18px', borderBottom: '1px solid var(--pf-border)', position: 'sticky', top: 0, zIndex: 20 }}>
              {CompanyPill}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {LocaleToggle}
                <BugReport locale={locale} companyId={selected?.id} role={role} variant="icon" />
                <IconButton onClick={toggleTheme} label={L('theme_toggle')} tone="gold">{theme === 'dark' ? <Moon size={16} strokeWidth={1.75} /> : <Sun size={16} strokeWidth={1.75} />}</IconButton>
                <IconButton onClick={signOut} label={L('signout')}><LogOut size={16} strokeWidth={1.75} /></IconButton>
              </div>
            </header>
          )}

          {viewAs && (
            <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', padding: '9px 16px', background: 'var(--pf-gold-soft)', borderBottom: '1px solid var(--pf-border)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>
              <span>Viewing <strong>{selected?.name}</strong> as its owner. Changes you make here are real.</span>
              <a href={`/admin/companies/${selected?.id}`} onClick={() => sessionStorage.removeItem(VIEW_AS_KEY)} style={{ color: 'var(--pf-gold)', textDecoration: 'none', fontWeight: 600 }}>Back to admin</a>
            </div>
          )}
          <main className="pf-scroll pf-ambient" style={{ flex: 1, padding: isMobile ? '20px 18px 104px' : '34px 40px 52px', maxWidth: '1320px', width: '100%', margin: '0 auto' }}>
            {children}
          </main>

          {isMobile && (
            <nav className="pf-tabbar" style={{ ['--n' as string]: tabs.length, ['--i' as string]: Math.max(0, tabs.findIndex(n => n.href === (pathname === '/partner/activity' ? '/partner/team' : pathname))) }}>
              {tabs.map(n => navLink(n, true))}
            </nav>
          )}
        </div>

        <Tour open={tourOpen} locale={locale} isMobile={isMobile} onClose={closeTour} />

        {switcherOpen && (
          <div onClick={() => setSwitcherOpen(false)} style={{ position: 'fixed', inset: 0, background: 'var(--pf-scrim)', zIndex: 60, display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', padding: isMobile ? 0 : '20px' }}>
            <div onClick={e => e.stopPropagation()} style={{ background: 'var(--pf-sheet)', border: '1px solid var(--pf-border)', borderRadius: isMobile ? '18px 18px 0 0' : '18px', padding: '20px', width: '100%', maxWidth: isMobile ? undefined : '380px' }}>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--pf-faint)', marginBottom: '14px' }}>{L('switch_company')}</div>
              {companies.map(c => (
                <button key={c.id} onClick={() => setCompanyId(c.id!)} style={{ display: 'flex', alignItems: 'center', gap: '11px', width: '100%', padding: '11px 10px', borderRadius: '12px', background: c.id === companyId ? 'var(--pf-card)' : 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                  <span style={{ width: '32px', height: '32px', borderRadius: '9px', background: 'var(--pf-green-soft)', color: 'var(--pf-gold)', display: 'grid', placeItems: 'center', fontFamily: 'var(--font-display)', fontSize: '14px' }}>{(c.name || '?').charAt(0).toUpperCase()}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '13.5px' }}>{c.name || 'Untitled'}</span>
                    <span style={{ display: 'block', fontFamily: 'var(--font-sans)', color: 'var(--pf-faint)', fontSize: '10.5px', textTransform: 'capitalize' }}>{c.city || '—'}</span>
                  </span>
                  {c.id === companyId && <span style={{ color: 'var(--pf-gold)' }}>✓</span>}
                </button>
              ))}
              {/* New companies are set up in the onboarding flow — that route
                  stays reachable for graduated partners (guard exempts it). */}
              <a href="/dashboard/companies/new" style={{ display: 'flex', alignItems: 'center', gap: '11px', padding: '11px 10px', marginTop: '4px', borderTop: '1px solid var(--pf-border)', textDecoration: 'none' }}>
                <span style={{ width: '32px', height: '32px', borderRadius: '9px', border: '1px dashed var(--pf-border-strong)', color: 'var(--pf-gold)', display: 'grid', placeItems: 'center', fontSize: '15px' }}>+</span>
                <span style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-gold)', fontSize: '12.5px', letterSpacing: '0.03em' }}>{L('add_company')}</span>
              </a>
            </div>
          </div>
        )}
      </div>
    </PartnerContext.Provider>
  )
}

export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return <ThemeProvider><Shell>{children}</Shell></ThemeProvider>
}
