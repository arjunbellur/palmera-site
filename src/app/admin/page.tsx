'use client'
// Overview ("Pulse") — the screen Arjun + Jordan open every morning: app
// growth (Samson's live data), the business numbers, what needs action, and
// a feed of what just happened. App + booking tiles are LIVE listeners;
// the activity feed is a one-shot merge with a refresh button.
import { adminApi } from '@/lib/admin-client'
import { getDemoListingIds } from '@/lib/firestore'
import { useEffect, useState, useMemo } from 'react'
import {
  subscribeAppProfiles, subscribeAllBookings, subscribeAllProviders, subscribeAllCompanies,
  getAppMoments, getAppReviews, getCountersignedUids,
} from '@/lib/firestore'
import { isAdminEmail } from '@/lib/admin'
import { docDate, countSince, startOfToday, startOfWeek, startOfMonth, isRealBooking, sumField, bucketByPeriod } from '@/lib/analytics'
import { Skeleton } from '@/components/partner/ui'
import TodayBoard, { type TodayAction, type TodayStat } from '@/components/admin/TodayBoard'
import type { AppProfile, AppDoc, Booking, Provider, Company } from '@/lib/schema'
import { Sparkles, CalendarDays, Camera, Star } from 'lucide-react'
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
  const [demoIds, setDemoIds] = useState<Set<string>>(new Set())
  const [profilesLoaded, setProfilesLoaded] = useState(false)
  const [bookingsLoaded, setBookingsLoaded] = useState(false)
  const [uncountersigned, setUncountersigned] = useState<number | null>(null)
  const [amendments, setAmendments] = useState(0)
  useEffect(() => { adminApi<{ waiting: number }>('GET', '/api/admin/amendments?waiting=1').then((r) => setAmendments(r.waiting)).catch(() => {}) }, [])
  const [social, setSocial] = useState<{ moments: AppDoc[]; reviews: AppDoc[] } | null>(null)

  // ── Live tiles ──
  useEffect(() => {
    const u1 = subscribeAppProfiles((ps) => { setProfiles(ps); setProfilesLoaded(true) })
    const u2 = subscribeAllBookings((bs) => { setBookings(bs.filter(isRealBooking)); setBookingsLoaded(true) })
    getDemoListingIds().then(setDemoIds).catch(() => {})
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
    if (b.status !== 'completed' || demoIds.has(b.experienceId)) return false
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

  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)
  const actions: TodayAction[] = [
    ...(refundsDue.rows.length > 0 ? [{ n: refundsDue.rows.length, label: plural(refundsDue.rows.length, 'Refund to send', 'Refunds to send'), sub: `${formatAmount(refundsDue.total)} XOF · ${refundsOverdue > 0 ? `${refundsOverdue} past the 48 hours promised` : 'within the 48 hours promised'}`, href: '/admin/money#refunds', urgent: true }] : []),
    ...(mail && mail.failed > 0 ? [{ n: mail.failed, label: plural(mail.failed, 'Email failed to send', 'Emails failed to send'), sub: 'last 24 hours', href: '/admin/emails', urgent: true }] : []),
    ...(stalePending.length > 0 ? [{ n: stalePending.length, label: plural(stalePending.length, 'Request unanswered', 'Requests unanswered'), sub: 'waiting on a partner for over 24 hours', href: '/admin/money' }] : []),
    ...(supportUnread > 0 ? [{ n: supportUnread, label: plural(supportUnread, 'Message waiting', 'Messages waiting'), sub: 'members waiting for a reply', href: '/admin/messages' }] : []),
    ...(shortSplitCount > 0 ? [{ n: shortSplitCount, label: plural(shortSplitCount, 'Split payment short', 'Split payments short'), sub: 'a guest left; settle the partner payout', href: '/admin/money' }] : []),
    ...((uncountersigned ?? 0) > 0 ? [{ n: uncountersigned ?? 0, label: plural(uncountersigned ?? 0, 'Agreement to countersign', 'Agreements to countersign'), href: '/admin/directory?agreement=signed' }] : []),
    ...(amendments > 0 ? [{ n: amendments, label: plural(amendments, 'Amendment to countersign', 'Amendments to countersign'), href: '/admin/directory?agreement=signed' }] : []),
    ...(unsigned > 0 ? [{ n: unsigned, label: plural(unsigned, 'Partner has not signed', 'Partners have not signed'), sub: 'the partner agreement', href: '/admin/directory?agreement=unsigned' }] : []),
    ...(incompleteCompanies.length > 0 ? [{ n: incompleteCompanies.length, label: plural(incompleteCompanies.length, 'Profile incomplete', 'Profiles incomplete'), sub: 'name or photos missing', href: '/admin/directory' }] : []),
  ]
  // Change against the same stretch before, in percent (undefined = nothing
  // to compare with, so no colour is shown).
  const pct = (nowV: number, before: number) => before > 0 ? Math.round(((nowV - before) / before) * 100) : undefined
  // Last 7 days against the 7 before: a part-week is never held up against
  // a whole one, which would paint every Monday red.
  const DAY = 24 * 3600 * 1000
  const rolling = (docs: Parameters<typeof docDate>[0][]) => {
    const t = Date.now(); let a = 0; let b = 0
    docs.forEach((x) => { const d = docDate(x)?.getTime(); if (!d) return; if (d >= t - 7 * DAY) a++; else if (d >= t - 14 * DAY) b++ })
    return pct(a, b)
  }
  const prevMonthStart = new Date(month); prevMonthStart.setMonth(prevMonthStart.getMonth() - 1)
  const prevMonthEnd = new Date(prevMonthStart.getTime() + (Date.now() - month.getTime()))
  const completedPrev = bookings.filter((b) => {
    if (b.status !== 'completed') return false
    const d = docDate(b, 'scheduledFor'); return d !== null && d >= prevMonthStart && d < prevMonthEnd
  })
  const stats: TodayStat[] = [
    { label: 'Bookings this week', value: String(weekBookings.length), spark: bookingSpark, delta: rolling(bookings), sub: `${byStatus('pending')} pending · ${byStatus('confirmed')} confirmed · ${byStatus('completed')} done`, href: '/admin/money' },
    { label: 'Booked this month', value: fmtXof(gmvMonth), unit: 'XOF', delta: pct(gmvMonth, sumField(completedPrev, 'bookingTotal')), sub: 'completed', href: '/admin/money' },
    { label: 'Commission', value: fmtXof(commissionMonth), unit: 'XOF', delta: pct(commissionMonth, sumField(completedPrev, 'commissionAmount')), sub: 'this month', href: '/admin/money' },
    { label: 'Members', value: String(profiles.length), spark: signupSpark, delta: rolling(profiles), sub: `+${signupsToday} today · +${signupsWeek} this week · ${plusCount} Plus`, href: '/admin/app' },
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
    <TodayBoard actions={actions} stats={stats} mail={mail ?? null} onRefresh={loadSocial}
      activity={activity ? activity.map((a) => ({ ...a, amount: a.amount != null ? `${fmtXof(a.amount)} XOF` : undefined })) : null} />
  )
}
