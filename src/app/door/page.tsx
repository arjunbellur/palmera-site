'use client'
// The DOOR surface — staff with the 'door' role land here and get exactly one
// tool: the ticket scanner for their company's bookings. No nav, no money,
// no settings. Sign-in + claim mirror the supplier portal; access is the
// staff_access doc booking rules key on.
import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { onAuthChange, signIn, signUp, resetPassword, logOut, needsEmailVerification } from '@/lib/auth'
import { ThemeProvider, useTheme } from '@/lib/theme'
import EventOrders, { useEventOrders } from '@/components/partner/EventOrders'
import { serveEventOrder } from '@/lib/firestore'
import { auth } from '@/lib/firebase'
import { getStaffByUid, claimStaffByEmail, subscribeBookingsForStaff, checkInBookingGuest, getCompany, getPublishedExperiencesByCompany } from '@/lib/firestore'
import { eventEnds, isTonight } from '@/lib/booking-window'
import { isAdminEmail } from '@/lib/admin'
import type { Booking, Experience, StaffMember } from '@/lib/schema'
import type { Locale } from '@/app/partner/i18n'
import { Chip, PrimaryButton, EmptyState, Spinner, IconButton, fieldStyle } from '@/components/partner/ui'
import { PartyList, useParties } from '@/components/partner/PartyList'
import VerifyEmailGate from '@/components/dashboard/VerifyEmailGate'
import { ScanLine, LogOut, DoorOpen } from 'lucide-react'
const TicketScanner = dynamic(() => import('@/components/partner/TicketScanner'), { ssr: false })

const STR = {
  fr: {
    tag: 'Porte', title: 'Accès porte', intro: 'Connectez-vous avec l’adresse e-mail invitée par votre établissement.',
    email: 'Adresse e-mail', password: 'Mot de passe', signin: 'Se connecter', signup: 'Créer mon accès',
    first: 'Première connexion ? Créez votre mot de passe avec la même adresse.', back: 'Déjà un accès ? Se connecter', forgot: 'Mot de passe oublié',
    none_t: 'Aucun accès', none_b: 'Aucun accès porte n’est associé à cette adresse. Demandez à votre établissement de vous inviter (Réglages → Équipe).',
    find: 'Chercher un nom, un numéro ou un code', open: 'Ouvrir le scanner', guests: 'pers.', paid: 'Payé', unpaid: 'À payer', arrived: 'arrivés', today: 'réservation(s) confirmées aujourd’hui', signout: 'Déconnexion', reset_sent: 'E-mail envoyé.',
  },
  en: {
    tag: 'Door', title: 'Door access', intro: 'Sign in with the email your venue invited.',
    email: 'Email address', password: 'Password', signin: 'Sign in', signup: 'Create my access',
    first: 'First time? Create your password with the same email.', back: 'Already have access? Sign in', forgot: 'Forgot password',
    none_t: 'No access', none_b: 'No door access is linked to this email. Ask your venue to invite you (Settings → Team).',
    find: 'Find a name, number or code', open: 'Open the scanner', guests: 'guests', paid: 'Paid', unpaid: 'Unpaid', arrived: 'in', today: 'confirmed reservation(s) today', signout: 'Sign out', reset_sent: 'Email sent.',
  },
}

function Shell() {
  const { theme } = useTheme()
  const [locale] = useState<Locale>(() => (typeof document !== 'undefined' && document.cookie.includes('locale=en') ? 'en' : 'fr'))
  const s = STR[locale]
  const [state, setState] = useState<'loading' | 'out' | 'unverified' | 'none' | 'in'>('loading')
  const [email, setEmail] = useState('')
  const [member, setMember] = useState<StaffMember | null>(null)
  const [companyName, setCompanyName] = useState('')
  const [bookings, setBookings] = useState<Booking[]>([])
  const [scanOpen, setScanOpen] = useState(true)
  const [pick, setPick] = useState<string | null>(null)
  const [find, setFind] = useState('')
  const [listings, setListings] = useState<Experience[]>([])
  const orders = useEventOrders(member?.companyId)
  const [form, setForm] = useState({ email: '', pw: '' })
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const unsub = onAuthChange(async (user) => {
      if (!user) { setState('out'); setMember(null); return }
      setEmail(user.email || '')
      if (needsEmailVerification(user) || !user.emailVerified) { setState('unverified'); return }
      try {
        // An admin sees a business's door exactly as its bouncer does:
        // palmeraexp.com/door?company=<id> (Dec 21 #61).
        const asCompany = new URLSearchParams(window.location.search).get('company')
        if (asCompany && isAdminEmail(user.email)) {
          setMember({ companyId: asCompany, name: 'Palmera', role: 'door' } as StaffMember)
          getCompany(asCompany).then(c => setCompanyName(c?.name || '')).catch(() => {})
          setState('in'); return
        }
        let m = await getStaffByUid(user.uid)
        if (!m && user.email) m = await claimStaffByEmail(user.email, user.uid)
        if (!m) { setState('none'); return }
        setMember(m)
        getCompany(m.companyId).then(c => setCompanyName(c?.name || '')).catch(() => {})
        setState('in')
      } catch (e) { console.error('door lookup failed:', e); setState('none') }
    })
    return () => unsub()
  }, [])

  useEffect(() => {
    if (state !== 'in' || !member) return
    const unsub = subscribeBookingsForStaff(member.companyId, setBookings)
    getPublishedExperiencesByCompany(member.companyId).then(setListings).catch(() => {})
    return () => unsub()
  }, [state, member])

  const submit = async () => {
    setErr(''); setBusy(true)
    try { mode === 'signin' ? await signIn(form.email.trim(), form.pw) : await signUp(form.email.trim(), form.pw) }
    catch (e) { setErr(String((e as { code?: string })?.code || 'error').replace('auth/', '').replace(/-/g, ' ')) }
    setBusy(false)
  }

  const when = (b: Booking) => (b.scheduledFor as { toDate?: () => Date })?.toDate?.() ?? null
  // Tonight runs past midnight: a booking counts until its event ends plus an hour (Dec 21 #49).
  const ends = eventEnds(listings)
  const isToday = (b: Booking) => isTonight(b, ends)
  const today = bookings.filter(b => b.status === 'confirmed' && isToday(b)).length
  // Today's guest list: who is expected and who is already in.
  const guestList = bookings.filter(b => ['confirmed', 'completed'].includes(b.status) && isToday(b))
    .sort((a, b) => (when(a)?.getTime() ?? 0) - (when(b)?.getTime() ?? 0))
  // Everyone in each group. Nothing below depends on it: without it the list is the bookings alone.
  const parties = useParties(state === 'in' ? member?.companyId : undefined, guestList, orders)
  // The backup when a guest cannot open their ticket (Dec 21 #50): find them by name, number or code.
  const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
  const q = find.trim().toLowerCase()
  const shownList = !q ? guestList : guestList.filter(b => `${b.customerName} ${b.id} ${(parties[b.id!]?.people ?? []).map(p => p.name || '').join(' ')}`.toLowerCase().includes(q) || (digits(q).length >= 4 && digits(b.customerPhone ?? b.checkout?.customerPhone).includes(digits(q))))

  const center: React.CSSProperties = { minHeight: '100vh', background: 'var(--pf-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }
  const Brand = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '9px', justifyContent: 'center', marginBottom: '18px' }}>
      <img loading="lazy" decoding="async" src="/images/brand/palmera-palm-192.png" alt="" width={24} height={24} style={{ objectFit: 'contain' }} />
      <span style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '14px', letterSpacing: '0.12em' }}>PALMERA</span>
      <Chip tone="gold">{s.tag}</Chip>
    </div>
  )

  if (state === 'loading') return <div data-theme={theme} style={center}><Spinner /></div>
  if (state === 'unverified') return <div data-theme={theme}><VerifyEmailGate email={email} locale={locale} onVerified={() => window.location.reload()} /></div>
  if (state === 'out') return (
    <div data-theme={theme} style={center}>
      <div className="pf-glass" style={{ width: 'min(380px, 100%)', borderRadius: '18px', padding: '28px' }}>
        {Brand}
        <h1 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '20px', fontWeight: 600, margin: '0 0 6px', textAlign: 'center' }}>{s.title}</h1>
        <p style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-muted)', fontSize: '12.5px', lineHeight: 1.5, margin: '0 0 16px', textAlign: 'center' }}>{s.intro}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <input style={fieldStyle} type="email" placeholder={s.email} value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
          <input style={fieldStyle} type="password" placeholder={s.password} value={form.pw} onChange={e => setForm(f => ({ ...f, pw: e.target.value }))} onKeyDown={e => e.key === 'Enter' && submit()} />
          {err && <p style={{ color: 'var(--pf-alert)', fontFamily: 'var(--font-sans)', fontSize: '12px', margin: 0 }}>{err}</p>}
          <PrimaryButton fullWidth disabled={busy} onClick={submit}>{busy ? '…' : mode === 'signin' ? s.signin : s.signup}</PrimaryButton>
          <button onClick={() => setMode(m => m === 'signin' ? 'signup' : 'signin')} style={{ background: 'none', border: 'none', color: 'var(--pf-gold)', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '12px', padding: '4px 0' }}>{mode === 'signin' ? s.first : s.back}</button>
          {mode === 'signin' && <button onClick={async () => { if (form.email.trim()) { await resetPassword(form.email.trim()).catch(() => {}); setErr(s.reset_sent) } }} style={{ background: 'none', border: 'none', color: 'var(--pf-faint)', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '11px', padding: 0 }}>{s.forgot}</button>}
        </div>
      </div>
    </div>
  )
  if (state === 'none') return (
    <div data-theme={theme} style={center}>
      <div style={{ width: 'min(400px,100%)' }}>
        <EmptyState icon={<DoorOpen size={22} strokeWidth={1.75} />} title={s.none_t} body={`${s.none_b} (${email})`}
          action={<PrimaryButton onClick={() => logOut()}>{s.signout}</PrimaryButton>} />
      </div>
    </div>
  )

  return (
    <div data-theme={theme} style={{ minHeight: '100vh', background: 'var(--pf-bg)', display: 'flex', flexDirection: 'column' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--pf-border)', background: 'var(--pf-nav)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
          <img loading="lazy" decoding="async" src="/images/brand/palmera-palm-192.png" alt="" width={22} height={22} style={{ objectFit: 'contain' }} />
          <div>
            <div style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '13.5px' }}>{companyName || '—'}</div>
            <div style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-faint)', fontSize: '10px' }}>{member?.name} · {s.tag}</div>
          </div>
        </div>
        <IconButton onClick={() => logOut()} label={s.signout}><LogOut size={15} strokeWidth={1.75} /></IconButton>
      </header>
      <main className="pf-ambient" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', padding: '24px 16px' }}>
        <p style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-muted)', fontSize: '13px', margin: 0 }}>{today} {s.today}</p>
        <PrimaryButton onClick={() => { setPick(null); setScanOpen(true) }}><ScanLine size={16} strokeWidth={1.75} /> {s.open}</PrimaryButton>
        <div style={{ width: 'min(520px, 100%)' }}><EventOrders orders={orders} uid={auth.currentUser?.uid || ''} locale={locale} showMoney={false} /></div>
        {guestList.length > 0 && <input style={{ ...fieldStyle, width: 'min(520px, 100%)' }} type="search" placeholder={s.find} value={find} onChange={e => setFind(e.target.value)} />}
        {shownList.length > 0 && (
          <div className="pf-glass" style={{ width: 'min(520px, 100%)', borderRadius: '16px', padding: '6px 16px' }}>
            {shownList.map((b, i) => {
              const inCount = b.checkedInGuests?.length ?? 0
              const t = when(b)
              const party = parties[b.id!]
              return (
                <div key={b.id} style={{ borderTop: i === 0 ? 'none' : '1px solid var(--pf-border)' }}>
                <div role="button" tabIndex={0} onClick={() => { setPick(b.id!); setScanOpen(true) }} onKeyDown={e => { if (e.key === 'Enter') { setPick(b.id!); setScanOpen(true) } }} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '11px 0', cursor: 'pointer' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.customerName || '—'}</div>
                    <div style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-faint)', fontSize: '11.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {t ? t.toLocaleTimeString(locale === 'fr' ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' }) : ''} · {b.guestCount} {s.guests} · {(b.selections || []).map(x => (x.quantity > 1 ? `${x.quantity} × ${x.name}` : x.name)).join(', ') || b.title}
                    </div>
                  </div>
                  {b.paymentStatus === 'paid' && <Chip tone="green">{s.paid}</Chip>}
                  {b.paymentStatus === 'unpaid' && <Chip tone="neutral">{s.unpaid}</Chip>}
                  <Chip tone={inCount > 0 ? 'gold' : 'neutral'}>{inCount}/{b.guestCount} {s.arrived}</Chip>
                </div>
                {party && party.people.length > 1 && <div style={{ padding: '0 0 10px 12px' }}><PartyList party={party} fr={locale === 'fr'} compact /></div>}
                </div>
              )
            })}
          </div>
        )}
      </main>
      {scanOpen && (
        <TicketScanner key={pick || 'scan'} openBookingId={pick} bookings={bookings} locale={locale} onClose={() => { setScanOpen(false); setPick(null) }} orders={orders} onServe={async (o) => { await serveEventOrder(o.id!, auth.currentUser?.uid || '') }}
          onCheckIn={async (b, guestId) => { await checkInBookingGuest(b.id!, guestId, b.status === 'confirmed') }} />
      )}
    </div>
  )
}

export default function DoorPage() {
  return <ThemeProvider><Shell /></ThemeProvider>
}
