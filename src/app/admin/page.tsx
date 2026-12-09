'use client'
import Link from 'next/link'
// Overview ("Pulse") — the screen Arjun + Jordan open every morning: app
// growth (Samson's live data), the business numbers, what needs action, and
// a feed of what just happened. App + booking tiles are LIVE listeners;
// the activity feed is a one-shot merge with a refresh button.
import { useEffect, useState, useMemo } from 'react'
import {
  subscribeAppProfiles, subscribeAllBookings, subscribeAllProviders, subscribeAllCompanies,
  getAppMoments, getAppReviews, getCountersignedUids,
} from '@/lib/firestore'
import { isAdminEmail } from '@/lib/admin'
import { docDate, countSince, startOfToday, startOfWeek, startOfMonth, isRealBooking, sumField, bucketByPeriod } from '@/lib/analytics'
import { ScreenHeader, Chip, Skeleton, Money, SectionTitle, Disclosure, eyebrow } from '@/components/partner/ui'
import { CountTile, SparkTile, timeAgo, glass } from './ui'
import type { AppProfile, AppDoc, Booking, Provider, Company } from '@/lib/schema'
import { Sparkles, CalendarDays, Camera, Star, Users, TrendingUp, CalendarRange, Gem, Clock, Check } from 'lucide-react'
import { formatAmount } from '@/lib/money'
import { useSWRLite } from '@/lib/swr-lite'
import { useSupportUnread } from '@/lib/support'
import { shortSplits } from '@/lib/splits'
import { useAdmin } from './AdminContext'
import { refundDeadline } from '@/lib/refunds'
import { auth } from '@/lib/firebase'

const fmtXof = formatAmount

interface Activity {
  icon: React.ReactNode
  title: string
  detail: string
  when: Date
  avatar?: string | null
  chip?: { label: string; tone: 'gold' | 'green' | 'alert' | 'neutral' }
  amount?: number
}

export default function AdminOverview() {
  const [profiles, setProfiles] = useState<AppProfile[]>([])
  const [bookings, setBookings] = useState<Booking[]>([])
  const [providers, setProviders] = useState<Provider[]>([])
  const [companies, setCompanies] = useState<Company[]>([])
  const [profilesLoaded, setProfilesLoaded] = useState(false)
  const [bookingsLoaded, setBookingsLoaded] = useState(false)
  const [uncountersigned, setUncountersigned] = useState<number | null>(null)
  const [social, setSocial] = useState<{ moments: AppDoc[]; reviews: AppDoc[] } | null>(null)

  // ── Live tiles ──
  useEffect(() => {
    const u1 = subscribeAppProfiles((ps) => { setProfiles(ps); setProfilesLoaded(true) })
    const u2 = subscribeAllBookings((bs) => { setBookings(bs.filter(isRealBooking)); setBookingsLoaded(true) })
    const u3 = subscribeAllProviders((ps) => setProviders(ps.filter((p) => !isAdminEmail(p.email))))
    const u4 = subscribeAllCompanies(setCompanies)
    return () => { u1(); u2(); u3(); u4() }
  }, [])

  // Countersignature backlog (one read per signed provider, after first paint).
  useEffect(() => {
    const signed = providers.filter((p) => p.signoff)
    if (signed.length === 0) { setUncountersigned(providers.length ? 0 : null); return }
    let cancelled = false
    ;(async () => {
      const done = await getCountersignedUids()   // one query, not one read per provider
      if (!cancelled) setUncountersigned(signed.filter((p) => !done.has(p.uid)).length)
    })()
    return () => { cancelled = true }
  }, [providers])

  // ── Social payloads (one-shot; refresh button refetches). The feed itself
  // is DERIVED each render from live profiles/bookings + this cache, so a new
  // booking or signup pops into the feed the moment the listener fires. ──
  const loadSocial = async () => {
    setSocial(null)
    const [moments, reviews] = await Promise.all([getAppMoments(), getAppReviews()])
    setSocial({ moments, reviews })
  }
  useEffect(() => { loadSocial() }, [])

  const STATUS_TONE: Record<string, 'gold' | 'green' | 'alert' | 'neutral'> = {
    pending: 'gold', confirmed: 'green', completed: 'neutral', declined: 'alert', cancelled: 'alert', no_show: 'alert',
  }
  const activity: Activity[] | null = useMemo(() => {
    if (!social || !profilesLoaded || !bookingsLoaded) return null
    const byId = new Map(profiles.map((p) => [p.id, p]))
    // Some handles are stored WITH the @ already — normalize either way.
    const at = (h: string) => `@${h.replace(/^@+/, '')}`
    const who = (d: AppDoc) => { const p = byId.get(d.user_id as string); return p?.handle ? at(p.handle) : (p?.name || 'Someone') }
    const face = (d: AppDoc) => byId.get(d.user_id as string)?.avatar_url || null
    const items: Activity[] = []
    profiles.forEach((p) => {
      const d = docDate(p); if (!d) return
      items.push({ icon: <Sparkles size={10} strokeWidth={2} />, title: p.handle ? at(p.handle) : (p.name || 'New user'), detail: 'joined Palmera', when: d, avatar: p.avatar_url || null, chip: { label: 'new user', tone: 'gold' } })
    })
    bookings.forEach((b) => {
      const d = docDate(b); if (!d) return
      items.push({
        icon: <CalendarDays size={10} strokeWidth={2} />, title: b.customerName || 'A guest', detail: `booked ${b.title}`, when: d,
        avatar: byId.get(b.customerId)?.avatar_url || null,
        chip: { label: b.status.replace('_', ' '), tone: STATUS_TONE[b.status] || 'neutral' },
        amount: b.bookingTotal > 0 ? b.bookingTotal : undefined,
      })
    })
    social.moments.forEach((m) => {
      const d = docDate(m); if (!d) return
      items.push({ icon: <Camera size={10} strokeWidth={2} />, title: who(m), detail: m.caption ? `“${String(m.caption).slice(0, 70)}”` : 'posted a moment', when: d, avatar: face(m) })
    })
    social.reviews.forEach((r) => {
      const d = docDate(r); if (!d) return
      items.push({ icon: <Star size={10} strokeWidth={2} />, title: who(r), detail: 'left a review', when: d, avatar: face(r), chip: { label: `★ ${r.rating}`, tone: 'gold' } })
    })
    items.sort((a, b) => b.when.getTime() - a.when.getTime())
    return items.slice(0, 15)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [social, profiles, bookings, profilesLoaded, bookingsLoaded])

  const loading = !(profilesLoaded && bookingsLoaded)

  // ── Derivations ──
  const today = startOfToday(); const week = startOfWeek(); const month = startOfMonth()
  const signupsToday = countSince(profiles, today)
  const signupsWeek = countSince(profiles, week)
  const plusCount = profiles.filter((p) => p.is_plus).length

  const signupSpark = bucketByPeriod(profiles, { period: 'week', buckets: 8 }).map((b) => b.count)
  const bookingSpark = bucketByPeriod(bookings, { period: 'week', buckets: 8 }).map((b) => b.count)

  const weekBookings = bookings.filter((b) => { const d = docDate(b); return d !== null && d >= week })
  const byStatus = (st: string) => weekBookings.filter((b) => b.status === st).length
  const completedMonth = bookings.filter((b) => {
    if (b.status !== 'completed') return false
    const d = docDate(b, 'scheduledFor'); return d !== null && d >= month
  })
  const gmvMonth = sumField(completedMonth, 'bookingTotal')
  const commissionMonth = sumField(completedMonth, 'commissionAmount')

  // ── Pending actions ──
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000)
  const stalePending = bookings.filter((b) => { const d = docDate(b); return b.status === 'pending' && d !== null && d < dayAgo })
  const shortSplitCount = shortSplits(bookings).length
  // Every refund that has not reached a guest (host payment or a guest's
  // share), with no date window — from the admin shell's live list.
  const { refundsDue } = useAdmin()
  const refundsOverdue = refundsDue.rows.filter((r) => refundDeadline(r.due).overdue).length
  const supportUnread = useSupportUnread()
  const unsigned = providers.filter((p) => !p.signoff).length
  const incompleteCompanies = companies.filter((c) => !c.name || !c.heroPhoto || !c.logo)
  // Mail health (last 24h) — the Emails page is reached from here now.
  const { data: mail } = useSWRLite('admin:mail-health', async () => {
    const token = await auth.currentUser?.getIdToken()
    const res = await fetch('/api/admin/emails', { headers: { authorization: `Bearer ${token}` } })
    const j = await res.json() as { rows?: { kind: string; sentAt: string | null }[] }
    const since = Date.now() - 24 * 3600 * 1000
    const recent = (j.rows || []).filter((r) => r.sentAt && new Date(r.sentAt).getTime() >= since)
    return { sent: recent.filter((r) => r.kind !== 'send_failed' && r.kind !== 'skipped').length, failed: recent.filter((r) => r.kind === 'send_failed').length }
  })

  const actions = [
    ...(refundsDue.rows.length > 0 ? [{ text: `${refundsDue.rows.length} refund(s) have not reached the guest — ${formatAmount(refundsDue.total)} XOF to send back by hand${refundsOverdue > 0 ? ` · ${refundsOverdue} past the 48 hours promised` : ' within the 48 hours promised'}`, href: '/admin/money#refunds' }] : []),
    ...(mail && mail.failed > 0 ? [{ text: `${mail.failed} email(s) failed to send in the last 24h`, href: '/admin/emails' }] : []),
    ...(stalePending.length > 0 ? [{ text: `${stalePending.length} pending booking(s) waiting on a partner for over 24h`, href: '/admin/directory' }] : []),
    ...(unsigned > 0 ? [{ text: `${unsigned} partner(s) haven't signed the agreement`, href: '/admin/directory?agreement=unsigned' }] : []),
    ...((uncountersigned ?? 0) > 0 ? [{ text: `${uncountersigned} signed agreement(s) awaiting your countersignature`, href: '/admin/directory?agreement=signed' }] : []),
    ...(incompleteCompanies.length > 0 ? [{ text: `${incompleteCompanies.length} company profile(s) missing name or photos`, href: '/admin/directory' }] : []),
    ...(shortSplitCount > 0 ? [{ text: `${shortSplitCount} group booking(s) not fully covered after a guest left — settle the partner payout`, href: '/admin/money' }] : []),
    ...(supportUnread > 0 ? [{ text: `${supportUnread} support message(s) waiting for a reply`, href: '/admin/messages' }] : []),
  ]

  if (loading) return (
    <div className="pf-in">
      <Skeleton height="74px" style={{ maxWidth: '30rem', marginBottom: '22px' }} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', marginBottom: '12px' }}>
        <Skeleton height="86px" /><Skeleton height="86px" /><Skeleton height="86px" /><Skeleton height="86px" />
      </div>
      <Skeleton height="220px" />
    </div>
  )

  return (
    <div className="pf-in">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap' }}>
        <ScreenHeader label="Palmera HQ" title="Overview" intro="The pulse of the app and the business — live." />
        <span style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Link href="/admin/ai" style={{ fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-gold)', textDecoration: 'none', letterSpacing: '0.03em' }}>AI access →</Link>
          <Chip tone="green">● Live</Chip>
        </span>
      </div>

      {/* Overview-first: the App + Business tiles are the headline; actions,
          mail health and the feed are collapsed sections with a digest. */}
      {/* App growth */}
      <SectionTitle>App</SectionTitle>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '12px' }}>
        <SparkTile icon={<Users size={14} strokeWidth={1.75} />} label="App users" value={profiles.length} spark={signupSpark} featured />
        <CountTile icon={<TrendingUp size={14} strokeWidth={1.75} />} label="Signups today" value={signupsToday} tone={signupsToday > 0 ? 'gold' : undefined} />
        <CountTile icon={<CalendarRange size={14} strokeWidth={1.75} />} label="This week" value={signupsWeek} />
        <CountTile icon={<Gem size={14} strokeWidth={1.75} />} label="Plus members" value={plusCount} />
      </div>

      {/* Business */}
      <SectionTitle>Business · this week</SectionTitle>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '12px' }}>
        <SparkTile icon={<CalendarDays size={14} strokeWidth={1.75} />} label="New bookings" value={weekBookings.length} spark={bookingSpark} />
        <CountTile icon={<Clock size={14} strokeWidth={1.75} />} label="Pending" value={byStatus('pending')} tone={byStatus('pending') > 0 ? 'gold' : undefined} />
        <CountTile icon={<Check size={14} strokeWidth={1.75} />} label="Confirmed" value={byStatus('confirmed')} />
        <CountTile icon={<Sparkles size={14} strokeWidth={1.75} />} label="Completed" value={byStatus('completed')} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))', gap: '12px', marginTop: '12px' }}>
        <div className="pf-glass pf-glass-gold" style={glass}>
          <div style={eyebrow}>GMV this month · completed</div>
          <div style={{ marginTop: '8px' }}><Money amount={fmtXof(gmvMonth)} size={34} /></div>
        </div>
        <div className="pf-glass pf-glass-gold" style={glass}>
          <div style={eyebrow}>Palmera commission this month</div>
          <div style={{ marginTop: '8px' }}><Money amount={fmtXof(commissionMonth)} size={34} /></div>
        </div>
      </div>

      <div style={{ height: '6px' }} />

      {/* Pending actions — open by default whenever there is something to do. */}
      <Disclosure id="overview.actions" title="Needs attention" needsAction={actions.length > 0}
        summary={actions.length > 0 ? `${actions.length} item(s)` : 'nothing pending'}>
        {actions.length > 0 ? (
          <div className="pf-glass" style={{ ...glass, padding: '14px 16px' }}>
            {actions.map((a, i) => (
              <a key={a.text} href={a.href} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '8px 0', textDecoration: 'none', borderTop: i > 0 ? '1px solid var(--pf-border)' : 'none' }}>
                <span style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '13.5px' }}>{a.text}</span>
                <span style={{ color: 'var(--pf-gold)', fontSize: '13px', flexShrink: 0 }}>→</span>
              </a>
            ))}
          </div>
        ) : (
          <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)', fontStyle: 'italic', margin: 0 }}>Nothing needs attention.</p>
        )}
      </Disclosure>

      <Disclosure id="overview.mail" title="Emails · last 24h"
        summary={mail ? `${mail.sent} sent · ${mail.failed} failed` : '…'}>
        <div className="pf-glass" style={{ ...glass, padding: '12px 16px' }}>
          <Link href="/admin/emails" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', textDecoration: 'none' }}>
            <span style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>
              <span style={{ ...eyebrow, display: 'block', marginBottom: '3px' }}>Emails · last 24h</span>
              {mail ? `${mail.sent} sent${mail.failed ? ` · ${mail.failed} failed` : ''}` : '…'}
            </span>
            <span style={{ color: mail?.failed ? 'var(--pf-alert)' : 'var(--pf-gold)', fontSize: '13px' }}>→</span>
          </Link>
        </div>
      </Disclosure>

      {/* Activity feed */}
      <Disclosure id="overview.activity" title="Latest activity"
        summary={activity === null ? '…' : activity[0] ? `${activity[0].title} ${activity[0].detail}` : 'nothing yet'}
        action={<button onClick={loadSocial} style={{ background: 'transparent', border: 'none', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '11.5px', cursor: 'pointer', padding: 0, whiteSpace: 'nowrap' }}>↻ Refresh</button>}>
      {activity === null ? (
        <Skeleton height="220px" />
      ) : activity.length === 0 ? (
        <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)', fontStyle: 'italic' }}>Nothing yet.</p>
      ) : (
        <div className="pf-glass" style={{ ...glass, padding: '8px' }}>
          {/* Push-notification idiom: avatar chip with an event badge, bold
              sans title + muted meta line, status/amount on the right. Rows
              stagger in and lift on hover (.pf-note). */}
          {activity.map((a, i) => (
            <div key={`${a.title}_${a.when.getTime()}`} className="pf-note" style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', animationDelay: `${Math.min(i * 45, 500)}ms` }}>
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <span style={{ width: '36px', height: '36px', borderRadius: '12px', background: 'var(--pf-green-soft)', border: '1px solid var(--pf-border-strong)', color: 'var(--pf-gold)', display: 'grid', placeItems: 'center', fontSize: '14px', overflow: 'hidden' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {a.avatar ? <img loading="lazy" decoding="async" src={a.avatar} alt="" style={{ width: '36px', height: '36px', objectFit: 'cover', display: 'block' }} /> : a.icon}
                </span>
                {/* Event badge on the avatar corner — the notification tell. */}
                <span style={{ position: 'absolute', right: '-4px', bottom: '-4px', width: '16px', height: '16px', borderRadius: '6px', background: 'var(--pf-gold-deep)', color: '#0a0e18', display: 'grid', placeItems: 'center', fontSize: '10px', border: '2px solid var(--pf-card-solid)' }}>{a.icon}</span>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-text)', fontSize: '12.5px', letterSpacing: '0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {a.title} <span style={{ color: 'var(--pf-muted)' }}>{a.detail}</span>
                </div>
                <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10px', color: 'var(--pf-faint)', marginTop: '3px' }}>{timeAgo(a.when)}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                {a.amount != null && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-gold)' }}>+{fmtXof(a.amount)}</span>}
                {a.chip && <Chip tone={a.chip.tone}>{a.chip.label}</Chip>}
              </div>
            </div>
          ))}
        </div>
      )}
      </Disclosure>
    </div>
  )
}
