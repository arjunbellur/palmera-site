'use client'
import { canCloseByHand, paymentMethodAndNumber } from '@/lib/payments'
import Link from 'next/link'
import { useSWRLite } from '@/lib/swr-lite'
// Money — every booking across all partners, revenue, and what Palmera will
// owe each company. Read-only over collections the admin rules already allow;
// all filtering client-side (no query shapes → no indexes). Filters live in
// the URL so a view can be shared or reloaded.
import { useEffect, useState, Suspense } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { getCompanyAdmin, getAllBookingsAdmin, getAllCompanies, getAppProfiles, getPayoutProfile, markRefundedManually, settlePayoutAdjustment, markCopayRefundedManually, getAllExperiencesAdmin, getAllSupplyOrders, getSupplierLedger, getPayoutRecords } from '@/lib/firestore'
import { MAIN_CATEGORIES, classifyListing, isMainCategoryId } from '@/lib/categories'
import { refundSummary, refundKindLabel, refundTone, isCancelledPaid, refundDue, refundDeadline, refundFailureText, type RefundKind } from '@/lib/refunds'
import { shortSplits, copayManualRefunds, splitReasonLabel } from '@/lib/splits'
import { useAdmin } from '../AdminContext'
import { docDate, isRealBooking, startOfMonth, sumField, bucketByPeriod } from '@/lib/analytics'
import { ScreenHeader, Chip, Skeleton, Money, EmptyState, Disclosure, card, eyebrow, SearchInput, type Tone } from '@/components/partner/ui'
import { BarChart, RankPills, Donut } from '@/components/charts'
import EventMoney from '@/components/partner/EventMoney'
import MoneyOverview from '@/components/admin/MoneyOverview'
import OwedToPartners from '@/components/admin/OwedToPartners'
import PaymentRefs from '@/components/admin/PaymentRefs'
import RetryRefund from '@/components/admin/RetryRefund'
import { adminApi } from '@/lib/admin-client'
import { payoutIds } from '@/lib/partner-money'
import { walletFor } from '@/lib/payment-ref'
import type { RetryState } from '@/lib/refund-retry'
import { FilterChip, inputStyle, formatDate, glass } from '../ui'
import type { Booking, BookingStatus, Company, AppProfile, CompanyPayoutProfile } from '@/lib/schema'
import { Wallet, CalendarDays, Undo2, Users } from 'lucide-react'
import { formatAmount, isDelivered, isUpcoming } from '@/lib/money'

const fmt = formatAmount

const STATUS_TONE: Record<string, Tone> = {
  pending: 'gold', confirmed: 'green', completed: 'neutral', declined: 'alert', cancelled: 'alert', no_show: 'alert',
}
const STATUSES: BookingStatus[] = ['pending', 'confirmed', 'completed', 'declined', 'cancelled', 'no_show']

function MoneySkeleton() {
  return (
    <div className="pf-in">
      <Skeleton height="74px" style={{ maxWidth: '30rem', marginBottom: '22px' }} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '12px' }}>
        <Skeleton height="86px" /><Skeleton height="86px" /><Skeleton height="86px" />
      </div>
      <Skeleton height="300px" />
    </div>
  )
}

function AdminMoney() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // Cached across visits (stale-while-revalidate) — the page paints at once
  // on the way back from another tab and refreshes behind.
  const { email: adminEmail } = useAdmin()
  const { data, loaded, setData } = useSWRLite('admin:money', async () => {
    const [bs, cos, ps, exps, orders, ledger, records] = await Promise.all([getAllBookingsAdmin(), getAllCompanies(), getAppProfiles(), getAllExperiencesAdmin(), getAllSupplyOrders().catch(() => []), getSupplierLedger().catch(() => []), getPayoutRecords().catch((e) => { console.error('payout records failed:', e); return null })])
    const real = bs.filter(isRealBooking)
    // Payout-detail presence, only for companies that have completed money.
    const owedIds = [...new Set(real.filter((b) => b.status === 'completed').map((b) => b.companyId))]
    const entries = await Promise.all(owedIds.map(async (id) => [id, await getPayoutProfile(id)] as const))
    // Businesses taking bookings with no commission rate saved (Dec 21 #75).
    const live = cos.filter((c) => c.id && exps.some((e) => e.companyId === c.id && e.status === 'published'))
    const noRate = (await Promise.all(live.map(async (c) => ((await getCompanyAdmin(c.id!).catch(() => null))?.commissionRate == null ? [{ id: c.id!, name: c.name || 'Untitled' }] : [])))).flat()
    return { noRate, bookings: real, orphans: bs.length - real.length, companies: cos, profiles: ps, experiences: exps, orders, ledger, records, payoutProfiles: Object.fromEntries(entries) as Record<string, CompanyPayoutProfile | null> }
  })
  const bookings: Booking[] = data?.bookings ?? []
  const orphans = data?.orphans ?? 0
  const companies: Company[] = data?.companies ?? []
  const profiles: AppProfile[] = data?.profiles ?? []
  const payoutProfiles = data?.payoutProfiles ?? {}
  const experiences = data?.experiences ?? []
  const orders = data?.orders ?? []
  const ledger = data?.ledger ?? []
  // Marketplace (dépôt-vente) money — computed here, the Suppliers page links to it.
  const market = (() => {
    const paid = orders.filter((o) => o.status === 'paid')
    const card = paid.filter((o) => o.paymentMethod === 'card')
    const off = paid.filter((o) => o.paymentMethod === 'off_platform')
    return {
      collected: card.reduce((t, o) => t + (o.finalTotal || 0), 0),
      commissionEarned: card.reduce((t, o) => t + (o.finalCommissionAmount || 0), 0),
      commissionOwed: off.reduce((t, o) => t + (o.finalCommissionAmount || 0), 0),
      netOwedToSuppliers: ledger.filter((l) => l.kind === 'order_net').reduce((t, l) => t + l.amount, 0),
      due: orders.filter((o) => o.status === 'payment_due').reduce((t, o) => t + (o.finalTotal || 0), 0),
      open: orders.filter((o) => ['submitted', 'pending_review', 'accepted', 'handed_over', 'reported', 'settled'].includes(o.status)).length,
    }
  })()

  // ── URL-backed filters ──
  const status = searchParams.get('status') || 'all'
  const co = searchParams.get('co') || 'all'
  const from = searchParams.get('from') || ''
  const to = searchParams.get('to') || ''
  const setParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value && value !== 'all') params.set(key, value); else params.delete(key)
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false })
  }

  // Hooks must run on every render — the search state used to sit after
  // this early return, so the first loaded render called one more hook than
  // the skeleton render and React threw (Rules of Hooks).
  const [q, setQ] = useState('')
  // Manual-refund close-out (pawaPay / PayDunya refunds the processor couldn't do).
  const [manualFor, setManualFor] = useState<string | null>(null)
  const [manualNote, setManualNote] = useState('')
  const [manualBusy, setManualBusy] = useState(false)
  const [manualError, setManualError] = useState('')
  // Split payments: settle a short payout / close out a co-payer refund sent by hand.
  const [adjFor, setAdjFor] = useState<string | null>(null)   // bookingId, or `${bookingId}:${uid}` for a co-payer refund
  const [adjNote, setAdjNote] = useState('')
  const [adjPayout, setAdjPayout] = useState('')
  const [adjBusy, setAdjBusy] = useState(false)
  const [adjError, setAdjError] = useState('')

  // Arriving from the refund banner or mail: the section only exists once the
  // data is in, so the browser's own jump to #refunds finds nothing. Do it here.
  useEffect(() => {
    if (loaded && window.location.hash === '#refunds') document.getElementById('refunds')?.scrollIntoView({ block: 'start' })
  }, [loaded])

  // Failed refunds: what has been tried, the wallet, and whether the payment
  // server takes a retry yet. Optional: without it the page is as before.
  const [retry, setRetry] = useState<RetryState | null>(null)
  useEffect(() => { adminApi<RetryState>('GET', '/api/admin/refund-retry').then(setRetry).catch(() => {}) }, [])

  if (!loaded) return <MoneySkeleton />

  const walletOf = (r: Booking['payment']) => walletFor(retry?.wallets ?? [], r)
  const asked = (key: string) => (st: RetryState['requests'][string]) => setRetry((x) => (x ? { ...x, requests: { ...x.requests, [key]: st } } : x))

  const eventGroups = new Map(experiences.map((e) => [e.id!, e.optionGroups || []] as const))
  const coName = new Map(companies.map((c) => [c.id, c.name || 'Untitled']))
  const byId = new Map(profiles.map((p) => [p.id, p]))
  const handleOf = (uid: string) => { const p = byId.get(uid); return p?.handle ? `@${p.handle.replace(/^@+/, '')}` : (p?.name || null) }

  // ── Explorer rows ──
  const fromD = from ? new Date(`${from}T00:00`) : null
  const toD = to ? new Date(`${to}T23:59:59`) : null
  const needle = q.trim().toLowerCase()
  const rows = bookings.filter((b) => {
    if (needle && ![b.title, b.customerName, b.id, handleOf(b.customerId) || ''].some(v => String(v || '').toLowerCase().includes(needle))) return false
    if (status !== 'all' && b.status !== status) return false
    if (co !== 'all' && b.companyId !== co) return false
    const d = docDate(b, 'scheduledFor')
    if (fromD && (!d || d < fromD)) return false
    if (toD && (!d || d > toD)) return false
    return true
  }).sort((a, b) => (docDate(b, 'scheduledFor')?.getTime() ?? 0) - (docDate(a, 'scheduledFor')?.getTime() ?? 0))

  // ── Revenue (completed only) ──
  // Delivered = completed OR confirmed with the date passed — money Palmera has
  // collected AND earned. (Auto-completion doesn't exist yet; this is what
  // 'completed' means in practice.)
  // Demo bookings are listed above but never counted (Dec 21 #61).
  const demoIds = new Set((data?.experiences ?? []).filter((e) => e.demo).map((e) => e.id))
  const counted = demoIds.size ? bookings.filter((b) => !demoIds.has(b.experienceId)) : bookings
  const completed = counted.filter(isDelivered)
  const upcomingB = counted.filter(isUpcoming)
  const collectedAll = sumField([...completed, ...upcomingB], 'bookingTotal')
  const owedAll = sumField(completed, 'payoutAmount')
  const heldForUpcoming = sumField(upcomingB, 'payoutAmount')
  const month = startOfMonth()
  const completedMonth = completed.filter((b) => { const d = docDate(b, 'scheduledFor'); return d !== null && d >= month })
  const gmvAll = sumField(completed, 'bookingTotal')
  const commAll = sumField(completed, 'commissionAmount')
  const gmvMonth = sumField(completedMonth, 'bookingTotal')
  const commMonth = sumField(completedMonth, 'commissionAmount')
  const commBuckets = bucketByPeriod(completed, { period: 'month', buckets: 6, dateKey: 'scheduledFor', sumOf: (b) => (b as Booking).commissionAmount || 0 })
  // Delivered vs everything that ended without delivery — never over 100%.
  const resolved = bookings.filter((b) => isDelivered(b) || ['declined', 'cancelled', 'no_show'].includes(b.status))
  const completionRate = resolved.length ? (completed.length / resolved.length) * 100 : 0

  const byCompany = (() => {
    const m = new Map<string, number>()
    const coLogo = new Map(companies.map((c) => [c.id, c.logo || null]))
    completed.forEach((b) => m.set(b.companyId, (m.get(b.companyId) || 0) + (b.bookingTotal || 0)))
    return [...m.entries()].filter(([, v]) => v > 0).map(([id, v]) => ({ label: coName.get(id) || '—', value: v, display: `${fmt(v)} XOF`, img: coLogo.get(id) || null })).sort((a, b) => b.value - a.value).slice(0, 5)
  })()
  // Revenue by APP category — the booked listing's main category (the pair
  // the app files it under), classified from the legacy id when a listing
  // predates the taxonomy. Was: the company's legacy config id ("nightlife").
  const expById = new Map(experiences.map((e) => [e.id!, e]))
  const mainLabel = new Map(MAIN_CATEGORIES.map((m) => [m.id, m.en]))
  const mainOfBooking = (b: Booking): string => {
    const e = expById.get(b.experienceId)
    if (e && isMainCategoryId(e.mainCategory)) return mainLabel.get(e.mainCategory) || e.mainCategory
    const main = classifyListing({ category: e?.category ?? companies.find((c) => c.id === b.companyId)?.category, title: e?.title ?? b.title, tag: e?.tag }).main
    return mainLabel.get(main) || main
  }
  const byCategory = (() => {
    const m = new Map<string, number>()
    completed.forEach((b) => { const k = mainOfBooking(b); m.set(k, (m.get(k) || 0) + (b.bookingTotal || 0)) })
    return [...m.entries()].filter(([, v]) => v > 0).map(([label, v]) => ({ label, value: v, display: `${fmt(v)} XOF` })).sort((a, b) => b.value - a.value).slice(0, 6)
  })()
  const byCity = (() => {
    const m = new Map<string, number>()
    completed.forEach((b) => { const city = String(expById.get(b.experienceId)?.city || companies.find((c) => c.id === b.companyId)?.city || '—'); const k = city.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); m.set(k, (m.get(k) || 0) + (b.bookingTotal || 0)) })
    return [...m.entries()].filter(([, v]) => v > 0).map(([label, v]) => ({ label, value: v, display: `${fmt(v)} XOF` })).sort((a, b) => b.value - a.value).slice(0, 6)
  })()

  // ── Payout readiness ──
  const owed = (() => {
    const m = new Map<string, { gross: number; commission: number; net: number; n: number }>()
    completed.forEach((b) => {
      const c = m.get(b.companyId) || { gross: 0, commission: 0, net: 0, n: 0 }
      c.gross += b.bookingTotal || 0; c.commission += b.commissionAmount || 0; c.net += b.payoutAmount || 0; c.n++
      m.set(b.companyId, c)
    })
    return [...m.entries()].map(([id, v]) => ({ id, name: coName.get(id) || '—', ...v, amount: v.net, hasPayout: !!payoutProfiles[id] })).sort((a, b) => b.amount - a.amount)
  })()

  return (
    <div className="pf-in">
      <ScreenHeader label="Palmera HQ" title="Bookings & money" intro="Every booking on the platform, the revenue behind it, and what Palmera owes each partner." />

      {(data?.noRate?.length ?? 0) > 0 && (
        <div className="pf-glass" style={{ ...glass, marginBottom: '12px', display: 'flex', flexWrap: 'wrap', gap: '8px 14px', alignItems: 'center' }}>
          <Chip tone="alert">No commission rate</Chip>
          {data!.noRate.map((c) => <a key={c.id} href={`/admin/companies/${c.id}?tab=admin`} style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>{c.name}</a>)}
        </div>
      )}
      <MoneyOverview bookings={counted} names={coName} />
      {/* The money position — how it actually flows: guests pay the full
          amount into Palmera's Stripe; Palmera keeps its commission; the net
          is owed to partners once the experience is delivered. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '12px' }}>
        <div className="pf-glass pf-glass-gold" style={glass}>
          <div style={eyebrow}>Collected · all time</div>
          <div style={{ marginTop: '8px' }}><Money amount={fmt(collectedAll)} size={30} /></div>
          <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>card and mobile money · delivered + upcoming</div>
        </div>
        <div className="pf-glass pf-glass-gold" style={glass}>
          <div style={eyebrow}>Palmera keeps · delivered</div>
          <div style={{ marginTop: '8px' }}><Money amount={fmt(commAll)} size={30} /></div>
          <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>{fmt(commMonth)} XOF this month · GMV {fmt(gmvAll)}</div>
        </div>
        <div className="pf-glass" style={glass}>
          <div style={eyebrow}>Partners’ part · delivered</div>
          <div style={{ marginTop: '8px' }}><Money amount={fmt(owedAll)} size={30} /></div>
          <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>within 7 business days of free cancellation ending</div>
        </div>
        <div className="pf-glass" style={glass}>
          <div style={eyebrow}>Held for upcoming</div>
          <div style={{ marginTop: '8px' }}><Money amount={fmt(heldForUpcoming)} size={30} /></div>
          <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>partners' net on bookings not yet delivered</div>
        </div>
      </div>

      <div style={{ height: '6px' }} />

      <Disclosure id="money.events" title="By event and payment method" defaultOpen>
        <EventMoney bookings={counted.filter((b) => (b.bookingTotal || 0) > 0)} groups={eventGroups} paidIds={data?.records ? payoutIds(data.records.ledger, data.records.payouts).paid : undefined} locale="en" businesses={coName} fileName="palmera-money" />
      </Disclosure>

      <Disclosure id="money.owed" title="Owed to partners" defaultOpen>
        <OwedToPartners bookings={counted} records={data?.records ?? null} names={coName} />
      </Disclosure>

      <Disclosure id="money.commission" title="Commission by month" defaultOpen
        summary={`${fmt(commMonth)} XOF this month · ${fmt(commAll)} all time`}>
        {commBuckets.some((b) => b.sum > 0)
          ? <BarChart data={commBuckets.map((b) => ({ label: b.label, value: b.sum, display: fmt(b.sum) }))} />
          : <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)', margin: 0 }}>No commission earned yet.</p>}
      </Disclosure>

      <Disclosure id="money.breakdown" title="Where revenue comes from"
        summary={[byCompany[0] && `top: ${byCompany[0].label}`, byCategory[0] && byCategory[0].label, byCity[0] && byCity[0].label, `${Math.round(completionRate)}% completion`].filter(Boolean).join(' · ')}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))', gap: '20px' }}>
          {byCompany.length > 0 && <div><div style={{ ...eyebrow, marginBottom: '10px' }}>By company</div><RankPills items={byCompany} /></div>}
          {byCategory.length > 0 && <div><div style={{ ...eyebrow, marginBottom: '10px' }}>By category</div><RankPills items={byCategory} /></div>}
          {byCity.length > 0 && <div><div style={{ ...eyebrow, marginBottom: '10px' }}>By city</div><RankPills items={byCity} /></div>}
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <Donut percent={completionRate} label="Completion rate" sub={`${completed.length} completed of ${resolved.length} resolved booking(s)`} />
          </div>
        </div>
      </Disclosure>

      <Disclosure id="money.payouts" title="Payout readiness" needsAction={owed.length > 0}
        summary={owed.length ? `${owed.length} partner(s) · ${fmt(owed.reduce((t, o) => t + o.amount, 0))} XOF owed · ${owed.filter((o) => !o.hasPayout).length} without payout details` : 'nothing owed yet'}>
      <p style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)', margin: '0 0 12px' }}>
        Net owed per partner on DELIVERED bookings (completed, or confirmed with the date passed). Guests paid Palmera in full; commission is already deducted here.
      </p>
      {owed.length === 0 ? (
        <EmptyState icon={<Wallet size={22} strokeWidth={1.75} />} title="Nothing owed yet" body="Once a paid booking's date passes, the partner's net builds up here." chip="Payouts on the 1st and 16th" />
      ) : (
        <div className="pf-glass" style={{ ...glass, padding: '6px 16px' }}>
          {owed.map((o, i) => (
            <div key={o.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '11px 0', borderTop: i > 0 ? '1px solid var(--pf-border)' : 'none', flexWrap: 'wrap' }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px', display: 'block' }}>{o.name}</span>
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)' }}>{o.n} delivered · guests paid {fmt(o.gross)} · Palmera keeps {fmt(o.commission)}</span>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Chip tone={o.hasPayout ? 'green' : 'alert'}>{o.hasPayout ? 'payout details ✓' : 'no payout details'}</Chip>
                <Money amount={fmt(o.amount)} size={18} />
              </span>
            </div>
          ))}
        </div>
      )}
      </Disclosure>

      {/* Marketplace money — same numbers the Suppliers › Orders page shows;
          this is their home, that page links here. */}
      <Disclosure id="money.marketplace" title="Marketplace"
        summary={`${fmt(market.collected)} XOF collected · ${fmt(market.due)} due · ${market.open} open order(s)`}
        action={<Link href="/admin/suppliers/orders" style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-gold)', textDecoration: 'none', whiteSpace: 'nowrap' }}>Orders →</Link>}>
      <p style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)', margin: '0 0 12px' }}>
        Dépôt-vente between suppliers and partners. Card settlements are collected by Palmera and the supplier's net accrues; cash or Wave handed to the supplier accrues the commission they owe Palmera instead.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '12px', marginBottom: '8px' }}>
        <div className="pf-glass" style={glass}><div style={eyebrow}>Collected by card</div><div style={{ marginTop: '8px' }}><Money amount={fmt(market.collected)} size={24} /></div></div>
        <div className="pf-glass" style={glass}><div style={eyebrow}>Commission earned</div><div style={{ marginTop: '8px' }}><Money amount={fmt(market.commissionEarned)} size={24} /></div></div>
        <div className={market.commissionOwed ? 'pf-glass pf-glass-gold' : 'pf-glass'} style={glass}><div style={eyebrow}>Owed by suppliers</div><div style={{ marginTop: '8px' }}><Money amount={fmt(market.commissionOwed)} size={24} /></div></div>
        <div className="pf-glass" style={glass}><div style={eyebrow}>Net owed to suppliers</div><div style={{ marginTop: '8px' }}><Money amount={fmt(market.netOwedToSuppliers)} size={24} /></div></div>
        <div className={market.due ? 'pf-glass pf-glass-gold' : 'pf-glass'} style={glass}><div style={eyebrow}>Payments due</div><div style={{ marginTop: '8px' }}><Money amount={fmt(market.due)} size={24} /></div><div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>{market.open} open order(s)</div></div>
      </div>
      </Disclosure>

      {/* Split payments — the app flags a booking when, after a co-payer was
          refunded or dropped, the money held is less than the bill (the
          booking keeps its status; the partner's payout is settled here), and
          when a co-payer refund the processor rejected must be sent by hand. */}
      {(() => {
        const short = shortSplits(bookings).sort((x, y) => (y.at?.getTime() ?? 0) - (x.at?.getTime() ?? 0))
        const copays = copayManualRefunds(bookings)
        const settled = bookings.filter((b) => b.payoutAdjustment?.settled && !b.payoutAdjustmentNeeded)
          .sort((x, y) => (docDate(x.payoutAdjustment?.settled ?? {}, 'at')?.getTime() ?? 0) - (docDate(y.payoutAdjustment?.settled ?? {}, 'at')?.getTime() ?? 0)).reverse()
        const uncovered = short.reduce((t, s) => t + (s.uncovered ?? 0), 0)
        const pending = short.length + copays.length
        const openSettle = (id: string, payout: number) => { setAdjFor(id); setAdjNote(''); setAdjPayout(String(payout)); setAdjError('') }
        const settle = async (id: string, commissionRate: number) => {
          const payout = Math.round(Number(adjPayout))
          if (!(payout >= 0)) { setAdjError('Enter the payout in XOF.'); return }
          setAdjBusy(true); setAdjError('')
          try {
            // Commission re-based on the money held: payout = held − commission.
            const held = Math.round(payout / Math.max(0.0001, 1 - commissionRate))
            await settlePayoutAdjustment(id, adminEmail, adjNote, payout, Math.max(0, held - payout))
            setData((d) => d ? { ...d, bookings: d.bookings.map((b) => b.id === id ? { ...b, payoutAdjustmentNeeded: false, payoutAmount: payout, commissionAmount: Math.max(0, held - payout), payoutAdjustment: { ...(b.payoutAdjustment ?? { heldXof: null, bookingTotal: b.bookingTotal, uncoveredXof: null, reason: '', uid: '', at: Date.now() }), settled: { by: adminEmail, note: adjNote, at: new Date(), payoutXof: payout } } } : b) } : d)
            setAdjFor(null)
          } catch { setAdjError('Could not save — try again.') }
          setAdjBusy(false)
        }
        const closeCopay = async (id: string, uid: string) => {
          setAdjBusy(true); setAdjError('')
          try {
            const b = bookings.find((x) => x.id === id)
            const left = Object.entries(b?.copayRefunds ?? {}).some(([u, st]) => u !== uid && st === 'manual_review')
            await markCopayRefundedManually(id, uid, adminEmail, adjNote, left)
            setData((d) => d ? { ...d, bookings: d.bookings.map((x) => x.id === id ? { ...x, refundNeedsReview: left, copayRefunds: { ...(x.copayRefunds ?? {}), [uid]: 'refunded' } } : x) } : d)
            setAdjFor(null)
          } catch { setAdjError('Could not save — try again.') }
          setAdjBusy(false)
        }
        const form = (onConfirm: () => void, label: string, withAmount: boolean) => (
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' }}>
            {withAmount && <input value={adjPayout} onChange={(e) => setAdjPayout(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" aria-label="Payout in XOF" style={{ ...inputStyle, width: '8rem' }} />}
            <input value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder={withAmount ? 'How it was agreed — e.g. partner OK with reduced payout, WhatsApp 3 Nov' : 'How it was sent — e.g. Wave to 77 xxx xx xx, ref …'} style={{ ...inputStyle, flex: '1 1 16rem' }} />
            <button disabled={adjBusy} onClick={onConfirm} className="pf-cap pf-cap-primary" style={{ padding: '8px 14px', border: 'none', color: '#f4ecdb', fontFamily: 'var(--font-sans)', fontSize: '11.5px', cursor: 'pointer' }}>{adjBusy ? 'Saving…' : label}</button>
            <button onClick={() => setAdjFor(null)} style={{ background: 'transparent', border: 'none', color: 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '11.5px', cursor: 'pointer' }}>Cancel</button>
            {adjError && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-alert)' }}>{adjError}</span>}
          </div>
        )
        const rowTitle = (b: Booking) => (
          <span style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '13.5px', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.title} <span style={{ color: 'var(--pf-muted)' }}>· {coName.get(b.companyId) || '—'}</span></span>
        )
        return (
          <Disclosure id="money.splits" title="Split payments" needsAction={pending > 0}
            summary={pending ? `${short.length ? `${short.length} short · ${fmt(uncovered)} XOF not covered` : ''}${short.length && copays.length ? ' · ' : ''}${copays.length ? `${copays.length} co-payer refund(s) need Palmera` : ''}` : `nothing pending · ${settled.length} settled`}>
            <p style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)', margin: '0 0 12px' }}>
              Group bookings paid in shares. When a guest is refunded or leaves after the others have paid, the money held falls short of the bill: the booking stays confirmed, the host is told, and the partner's payout is settled here on what was actually collected. A guest-share refund that failed stays here until it is done.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: '12px', marginBottom: '14px' }}>
              <div className={short.length ? 'pf-glass pf-glass-gold' : 'pf-glass'} style={glass}><div style={eyebrow}>Not fully covered</div><div style={{ marginTop: '8px' }}><Money amount={fmt(uncovered)} size={26} /></div><div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: short.length ? 'var(--pf-alert)' : 'var(--pf-muted)', marginTop: '8px' }}>{short.length} booking(s) to settle with the partner</div></div>
              <div className={copays.length ? 'pf-glass pf-glass-gold' : 'pf-glass'} style={glass}><div style={eyebrow}>Guest refunds to send</div><div style={{ marginTop: '8px' }}><Money amount={fmt(copays.reduce((t, c) => t + c.amount, 0))} size={26} /></div><div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: copays.length ? 'var(--pf-alert)' : 'var(--pf-muted)', marginTop: '8px' }}>{copays.length} share(s) the processor could not refund</div></div>
              <div className="pf-glass" style={glass}><div style={eyebrow}>Settled</div><div style={{ marginTop: '8px' }}><Money amount={fmt(settled.reduce((t, b) => t + (b.payoutAdjustment?.settled?.payoutXof ?? 0), 0))} size={26} /></div><div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>{settled.length} payout(s) re-based by hand</div></div>
            </div>
            {pending === 0 && settled.length === 0 ? (
              <EmptyState icon={<Users size={22} strokeWidth={1.75} />} title="No split needs Palmera" body="When a group booking's shares stop covering the bill, or a guest-share refund fails at the processor, it shows here." />
            ) : (
              <div className="pf-glass" style={{ ...glass, padding: '6px 16px', marginBottom: '8px' }}>
                {short.map((s, i) => (
                  <div key={s.b.id} style={{ padding: '11px 0', borderTop: i > 0 ? '1px solid var(--pf-border)' : 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                      <span style={{ minWidth: 0, flex: '1 1 16rem' }}>
                        {rowTitle(s.b)}
                        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)' }}>
                          host {handleOf(s.b.customerId) || s.b.customerName || 'guest'} · {s.b.status} · {formatDate(s.b.scheduledFor)} · {splitReasonLabel(s.reason)}{s.leaver ? ` (${handleOf(s.leaver) || 'guest'})` : ''}{s.at ? ` · ${formatDate(s.at)}` : ''}
                        </span>
                        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', display: 'block' }}>
                          bill {fmt(s.total)} · held {s.held === null ? 'unknown' : fmt(s.held)} · payout on paper {fmt(s.b.payoutAmount)} → suggested {fmt(s.suggestedPayout)} at {Math.round((s.b.commissionRate || 0) * 1000) / 10}%
                        </span>
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Chip tone="alert">Not fully covered</Chip>
                        <Money amount={fmt(s.uncovered ?? 0)} size={18} />
                        {adjFor !== s.b.id && <button onClick={() => openSettle(s.b.id!, s.suggestedPayout)} className="pf-cap pf-cap-ghost" style={{ padding: '7px 12px', border: '1px solid var(--pf-border-strong)', background: 'transparent', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '11px', cursor: 'pointer' }}>Settle payout…</button>}
                      </span>
                    </div>
                    {adjFor === s.b.id && form(() => settle(s.b.id!, s.b.commissionRate || 0), `Confirm payout ${fmt(Number(adjPayout) || 0)} XOF`, true)}
                  </div>
                ))}
                {copays.map((c, i) => (
                  <div key={`${c.b.id}:${c.uid}`} style={{ padding: '11px 0', borderTop: i > 0 || short.length ? '1px solid var(--pf-border)' : 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                      <span style={{ minWidth: 0, flex: '1 1 16rem' }}>
                        {rowTitle(c.b)}
                        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)' }}>
                          guest share of {handleOf(c.uid) || 'guest'} · host {handleOf(c.b.customerId) || c.b.customerName || 'guest'} · {c.b.status} · {formatDate(c.b.scheduledFor)} · {refundSummary(c.b, 'en').copays.find((x) => x.uid === c.uid)?.method || 'mobile money'}
                        </span>
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Chip tone="alert">{canCloseByHand(c.b.copayPayments?.[c.uid]) ? 'Refund needs Palmera' : 'Refund failed'}</Chip>
                        <Money amount={fmt(c.amount)} size={18} />
                        {canCloseByHand(c.b.copayPayments?.[c.uid]) && adjFor !== `${c.b.id}:${c.uid}` && <button onClick={() => openSettle(`${c.b.id}:${c.uid}`, 0)} className="pf-cap pf-cap-ghost" style={{ padding: '7px 12px', border: '1px solid var(--pf-border-strong)', background: 'transparent', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '11px', cursor: 'pointer' }}>Refunded by hand…</button>}
                        <RetryRefund state={retry} bookingId={c.b.id!} payer={c.uid} amount={c.amount} wallet={walletOf(c.b.copayPayments?.[c.uid])} marked={!!c.b.copayRefundManual?.[c.uid]} onAsked={asked(`${c.b.id}__${c.uid}`)} />
                      </span>
                    </div>
                    {adjFor === `${c.b.id}:${c.uid}` && form(() => closeCopay(c.b.id!, c.uid), `Confirm ${fmt(c.amount)} XOF sent`, false)}
                  </div>
                ))}
                {settled.slice(0, 20).map((b, i) => {
                  const st = b.payoutAdjustment!.settled!
                  return (
                    <div key={`settled:${b.id}`} style={{ padding: '11px 0', borderTop: i > 0 || pending ? '1px solid var(--pf-border)' : 'none', opacity: 0.8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                        <span style={{ minWidth: 0, flex: '1 1 16rem' }}>
                          {rowTitle(b)}
                          <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)' }}>settled {formatDate(st.at)} by {st.by}{st.note ? ` · ${st.note}` : ''} · bill {fmt(b.payoutAdjustment!.bookingTotal)}</span>
                        </span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <Chip tone="green">Settled</Chip>
                          <Money amount={fmt(st.payoutXof)} size={18} />
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Disclosure>
        )
      })()}

      {/* Cancellations & refunds — what happened to the money on every paid
          booking that was cancelled or declined. The app refunds Stripe at
          once and starts pawaPay refunds; the ones it could not do land here
          as "needs Palmera" until an admin closes them out by hand. */}
      {(() => {
        const all = bookings.filter(isCancelledPaid).map((b) => ({ b, r: refundSummary(b, 'en') }))
        // Checkouts abandoned before any money landed are noise here.
        const rows = all.filter(({ r }) => r.kind !== 'unpaid' || r.copays.some((c) => c.kind !== 'unpaid'))
          .sort((x, y) => (docDate(x.b, 'cancelledAt')?.getTime() ?? 0) - (docDate(y.b, 'cancelledAt')?.getTime() ?? 0)).reverse()
        const unpaidCancelled = all.length - rows.length
        const sum = (k: RefundKind) => rows.reduce((t, { r }) => t + (r.kind === k ? r.amount : 0) + r.copays.filter((c) => c.kind === k).reduce((a, c) => a + c.amount, 0), 0)
        const count = (k: RefundKind) => rows.filter(({ r }) => r.kind === k || r.copays.some((c) => c.kind === k)).length
        const refundedMonth = rows.filter(({ b }) => { const d = docDate(b, 'cancelledAt'); return d !== null && d >= month }).reduce((t, { r }) => t + (r.kind === 'refunded' ? r.amount : 0), 0)
        const closeOut = async (id: string) => {
          setManualBusy(true); setManualError('')
          try {
            await markRefundedManually(id, adminEmail, manualNote)
            // Optimistic: flip the receipt; the background refetch brings the timestamps.
            setData((d) => d ? { ...d, bookings: d.bookings.map((b) => b.id === id && b.payment ? { ...b, payment: { ...b.payment, status: 'refunded', refundState: 'refunded' } } : b) } : d)
            setManualFor(null); setManualNote('')
          } catch { setManualError('Could not save — try again.') }
          setManualBusy(false)
        }
        return (
          <div id="refunds" style={{ scrollMarginTop: '80px' }}>
            <Disclosure id="money.refunds" title="Cancellations & refunds" needsAction={count('manual') > 0 || rows.some(({ b }) => refundDue(b) !== null)}
              summary={`${fmt(sum('refunded'))} XOF refunded · ${count('manual') ? `${count('manual')} need Palmera` : 'nothing pending'} · ${fmt(sum('kept'))} XOF kept`}>
            <p style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)', margin: '0 0 12px' }}>
              Paid bookings that were cancelled or declined. Inside the free window the app refunds the guest (card at once, mobile money within minutes); after the cut-off the partner keeps the money. A pawaPay refund is done only when pawaPay confirms it. Any other refund that failed is sent by hand, then closed out here. Guests are promised their money within 48 hours of the cancellation.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: '12px', marginBottom: '14px' }}>
              <div className="pf-glass" style={glass}><div style={eyebrow}>Refunded to guests</div><div style={{ marginTop: '8px' }}><Money amount={fmt(sum('refunded'))} size={26} /></div><div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>{fmt(refundedMonth)} XOF this month · {count('refunded')} booking(s)</div></div>
              <div className="pf-glass" style={glass}><div style={eyebrow}>Refund in progress</div><div style={{ marginTop: '8px' }}><Money amount={fmt(sum('processing'))} size={26} /></div><div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>{count('processing')} mobile-money refund(s) settling</div></div>
              <div className={count('manual') ? 'pf-glass pf-glass-gold' : 'pf-glass'} style={glass}><div style={eyebrow}>Needs Palmera</div><div style={{ marginTop: '8px' }}><Money amount={fmt(sum('manual'))} size={26} /></div><div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: count('manual') ? 'var(--pf-alert)' : 'var(--pf-muted)', marginTop: '8px' }}>{count('manual')} refund(s) to send by hand</div></div>
              <div className="pf-glass" style={glass}><div style={eyebrow}>Kept by partners</div><div style={{ marginTop: '8px' }}><Money amount={fmt(sum('kept'))} size={26} /></div><div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '8px' }}>{count('kept')} late cancellation(s), no refund</div></div>
            </div>
            {(retry?.wallets.length ?? 0) > 0 && (
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)', margin: '0 0 12px' }}>pawaPay wallet: {retry!.wallets.map((w) => `${fmt(w.balance)} ${w.currency}`).join(' · ')}{retry!.walletAt ? ` · ${formatDate(retry!.walletAt)}` : ''}</p>
            )}
            {rows.length === 0 ? (
              <EmptyState icon={<Undo2 size={22} strokeWidth={1.75} />} title="No cancelled paid bookings" body={`Cancellations of paid bookings will show here with what happened to the money.${unpaidCancelled ? ` ${unpaidCancelled} checkout(s) were cancelled before any payment landed.` : ''}`} />
            ) : (
              <div className="pf-glass" style={{ ...glass, padding: '6px 16px', marginBottom: '8px' }}>
                {rows.slice(0, 60).map(({ b, r }, i) => (
                  <div key={b.id} style={{ padding: '11px 0', borderTop: i > 0 ? '1px solid var(--pf-border)' : 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                      <span style={{ minWidth: 0, flex: '1 1 16rem' }}>
                        <span style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '13.5px', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.title} <span style={{ color: 'var(--pf-muted)' }}>· {coName.get(b.companyId) || '—'}</span></span>
                        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)' }}>
                          {handleOf(b.customerId) || b.customerName || 'guest'} · {b.status} {formatDate(b.cancelledAt)} · {r.method}{r.charged ? ` (charged ${r.charged})` : ''}{r.copays.length ? ` · ${r.copays.length} guest share(s)` : ''}{b.payment?.refundState === 'refunded' && r.when ? ` · refunded ${formatDate(r.when)}` : ''}{r.kind === 'manual' ? ` · ${refundFailureText(b.payment?.refundFailureCode)}` : (refundDue(b)?.slow ?? 0) > 0 ? ' · started over 6 hours ago and has not arrived: check it with the processor' : ''}{(() => { const due = refundDue(b); if (!due) return null; const d = refundDeadline(due); return <strong style={{ fontWeight: 600, color: d.overdue ? 'var(--pf-alert)' : 'var(--pf-gold)' }}> · {d.text}</strong> })()}
                          {r.kind === 'manual' && (retry?.attempts[b.id!]?.n ?? 0) > 0 && ` · tried ${retry!.attempts[b.id!].n} time${retry!.attempts[b.id!].n === 1 ? '' : 's'}, last ${formatDate(retry!.attempts[b.id!].last)}`}
                        </span>
                        <PaymentRefs booking={b} />
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Chip tone={refundTone(r.kind)}>{r.kind === 'manual' && !canCloseByHand(b.payment) ? 'Refund failed' : refundKindLabel(r.kind, 'en')}</Chip>
                        <Money amount={fmt(r.kind === 'kept' ? r.amount : r.total || r.amount)} size={18} />
                        {(r.kind === 'manual' || refundDue(b) !== null) && canCloseByHand(b.payment) && manualFor !== b.id && <button onClick={() => { setManualFor(b.id!); setManualNote(''); setManualError('') }} className="pf-cap pf-cap-ghost" style={{ padding: '7px 12px', border: '1px solid var(--pf-border-strong)', background: 'transparent', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '11px', cursor: 'pointer' }}>Refunded by hand…</button>}
                        {r.kind === 'manual' && <RetryRefund state={retry} bookingId={b.id!} payer="host" amount={r.amount} wallet={walletOf(b.payment)} marked={!!b.payment?.refundManual} onAsked={asked(`${b.id}__host`)} />}
                      </span>
                    </div>
                    {manualFor === b.id && (
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' }}>
                        <input value={manualNote} onChange={(e) => setManualNote(e.target.value)} placeholder="How it was sent — e.g. Wave to 77 xxx xx xx, ref …" style={{ ...inputStyle, flex: '1 1 16rem' }} />
                        <button disabled={manualBusy} onClick={() => closeOut(b.id!)} className="pf-cap pf-cap-primary" style={{ padding: '8px 14px', border: 'none', color: '#f4ecdb', fontFamily: 'var(--font-sans)', fontSize: '11.5px', cursor: 'pointer' }}>{manualBusy ? 'Saving…' : `Confirm ${fmt(r.total || r.amount)} XOF sent`}</button>
                        <button onClick={() => setManualFor(null)} style={{ background: 'transparent', border: 'none', color: 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '11.5px', cursor: 'pointer' }}>Cancel</button>
                        {manualError && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-alert)' }}>{manualError}</span>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            </Disclosure>
          </div>
        )
      })()}

      {/* Bookings explorer — full width beneath the grid; the row list wants
          every pixel it can get. */}
      <Disclosure id="money.bookings" title="All bookings"
        summary={`${bookings.length} booking(s)${status !== 'all' || co !== 'all' || from || to ? ` · ${rows.length} match the filters` : ''}`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
        <div style={{ marginBottom: '10px' }}><SearchInput value={q} onChange={setQ} placeholder="Search bookings — guest, title, id…" /></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <span style={{ ...eyebrow, marginRight: '2px' }}>Status</span>
          {STATUSES.map((st) => (
            <FilterChip key={st} active={status === st} onClick={() => setParam('status', status === st ? 'all' : st)}>{st.replace('_', ' ')}</FilterChip>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <select value={co} onChange={(e) => setParam('co', e.target.value)} style={{ ...inputStyle, width: 'auto', appearance: 'none' }}>
            <option value="all">All companies</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name || 'Untitled'}</option>)}
          </select>
          <input type="date" value={from} onChange={(e) => setParam('from', e.target.value)} style={{ ...inputStyle, width: 'auto' }} />
          <span style={{ color: 'var(--pf-faint)', fontSize: '11px' }}>→</span>
          <input type="date" value={to} onChange={(e) => setParam('to', e.target.value)} style={{ ...inputStyle, width: 'auto' }} />
          {(status !== 'all' || co !== 'all' || from || to) && (
            <button onClick={() => { const q = new URLSearchParams(searchParams.toString()); for (const k of ['status', 'co', 'from', 'to']) q.delete(k); router.replace(q.size ? `${pathname}?${q}` : pathname, { scroll: false }) }} style={{ background: 'transparent', border: 'none', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '11px', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>Clear</button>
          )}
          <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)' }}>
            {rows.length} of {bookings.length}{orphans > 0 ? ` · ${orphans} malformed doc(s) hidden` : ''}
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={<CalendarDays size={22} strokeWidth={1.75} />} title="No bookings match" body="Try clearing a filter or widening the date range." />
      ) : (
        <div className="pf-glass" style={{ ...glass, padding: '8px' }}>
          {rows.map((b, i) => {
            const handle = handleOf(b.customerId)
            const d = docDate(b, 'scheduledFor')
            return (
              <div key={b.id} className="pf-note" style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', animationDelay: `${Math.min(i * 30, 400)}ms` }}>
                <span style={{ width: '36px', height: '36px', borderRadius: '12px', background: 'var(--pf-green-soft)', border: '1px solid var(--pf-border-strong)', color: 'var(--pf-gold)', display: 'grid', placeItems: 'center', fontSize: '13px', flexShrink: 0, overflow: 'hidden' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {byId.get(b.customerId)?.avatar_url ? <img loading="lazy" decoding="async" src={byId.get(b.customerId)!.avatar_url!} alt="" style={{ width: '36px', height: '36px', objectFit: 'cover', display: 'block' }} /> : '▤'}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-text)', fontSize: '12.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {b.title} <span style={{ color: 'var(--pf-muted)' }}>· {coName.get(b.companyId) || '—'}</span>
                  </div>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10px', color: 'var(--pf-faint)', marginTop: '3px' }}>
                    {d ? formatDate(d.toISOString()) : '—'} · {b.customerName || 'Guest'}{handle ? ` (${handle})` : ''} · {b.guestCount || 1} guest(s){b.payment ? ` · ${paymentMethodAndNumber(b.payment)}` : ''}
                  </div>
                  {b.payment && b.bookingTotal > 0 && (
                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-muted)', marginTop: '3px' }}>Paid {fmt(b.bookingTotal)} · Commission {fmt(b.commissionAmount)} · Business {fmt(b.payoutAmount)}</div>
                  )}
                  <PaymentRefs booking={b} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                  {b.bookingTotal > 0 && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-gold)' }}>{fmt(b.bookingTotal)}</span>}
                  <Chip tone={STATUS_TONE[b.status] || 'neutral'}>{b.status.replace('_', ' ')}</Chip>
                </div>
              </div>
            )
          })}
        </div>
      )}
      </Disclosure>
    </div>
  )
}

export default function AdminMoneyPage() {
  // useSearchParams requires a Suspense boundary at build time.
  return <Suspense fallback={<MoneySkeleton />}><AdminMoney /></Suspense>
}
