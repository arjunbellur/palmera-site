'use client'
// Emails — every row of `email_log`: what was sent, what was skipped and
// why, what failed. Read through /api/admin/emails (the collection has no
// client read rule, and rules are shared with the app), addresses already
// masked server-side. Filters are client-side like the Money page.
import { useState } from 'react'
import Link from 'next/link'
import { auth } from '@/lib/firebase'
import { adminApi } from '@/lib/admin-client'
import WatchersPanel from '@/components/admin/WatchersPanel'
import AppInvitesPanel from '@/components/admin/AppInvitesPanel'
import { useSWRLite } from '@/lib/swr-lite'
import { ScreenHeader, Chip, Skeleton, EmptyState, SearchInput, SectionTitle, SettingRow, Segmented, PrimaryButton, eyebrow, type Tone } from '@/components/partner/ui'
import { FilterChip, formatDate, timeAgo, glass, inputStyle } from '../ui'
import { Mail, MessageCircle } from 'lucide-react'

interface Row {
  id: string
  channel: 'email' | 'whatsapp'
  /** WhatsApp only: Twilio's last delivery report (sent, delivered, read, failed…). */
  delivery: string | null
  deliveryError: string | null
  kind: string
  event: string | null
  to: string
  sentAt: string | null
  title: string | null
  bookingId: string | null
  reason: string | null
  via: string | null
  /** A partner's reply to an alert (kind `wa_reply`): what they wrote. */
  body: string | null
}

type Status = 'sent' | 'skipped' | 'failed'
const SKIP_KINDS = new Set(['skipped', 'opted_out', 'duplicate_suppressed'])
const statusOf = (r: Row): { status: Status; label: string; chip: string } => {
  if (r.kind === 'wa_reply') return { status: 'sent', label: 'received', chip: 'received' }
  if (r.kind === 'send_failed') return { status: 'failed', label: `failed: ${r.reason || 'unknown'}`, chip: 'failed' }
  if (r.delivery === 'failed' || r.delivery === 'undelivered') return { status: 'failed', label: `failed: not delivered${r.deliveryError ? ` (Twilio ${r.deliveryError})` : ''}`, chip: 'failed' }
  if (SKIP_KINDS.has(r.kind)) return { status: 'skipped', label: `skipped: ${r.reason || r.kind.replace('_', ' ')}`, chip: 'skipped' }
  // A WhatsApp row says how far it got: sent, delivered, read.
  return { status: 'sent', label: 'sent', chip: r.channel === 'whatsapp' && r.delivery ? r.delivery : 'sent' }
}
const TONE: Record<Status, Tone> = { sent: 'green', skipped: 'neutral', failed: 'alert' }
/** The template name — for skip/failure rows the event tells which mail it was. */
const kindOf = (r: Row) => r.kind === 'wa_reply' ? 'reply from partner' : (r.kind === 'send_failed' || r.kind === 'skipped' ? r.event || r.kind : r.kind).replace(/^wa_/, '').replace(/_/g, ' ')

// ── WhatsApp alerts: what is connected, and a test ──────────────────────────
interface WaStatus {
  connected: boolean; missing: string[]; sender: string; replies: boolean
  templates: { name: string; lang: 'fr' | 'en'; optional: boolean; status: string }[]
  templatesError: string; approved: number; required: number
  businesses: { id: string; name: string; number: boolean; off: boolean }[]
}
const MESSAGES: { name: string; label: string }[] = [
  { name: 'palmera_booking_request', label: 'New request' },
  { name: 'palmera_booking_reminder', label: 'Reminder' },
  { name: 'palmera_booking_confirmed', label: 'Confirmed' },
  { name: 'palmera_booking_cancelled', label: 'Cancelled by guest' },
  { name: 'palmera_reservation_request', label: 'New request, no amount' },
  { name: 'palmera_reservation_confirmed', label: 'Confirmed, no amount' },
]
const TEST_KINDS = [{ id: 'request', label: 'Request' }, { id: 'reminder', label: 'Reminder' }, { id: 'confirmed', label: 'Confirmed' }, { id: 'cancelled', label: 'Cancelled' }] as const
const reviewTone = (status: string, optional: boolean): Tone =>
  status === 'approved' || status === 'listed' ? 'green' : status === 'missing' ? (optional ? 'neutral' : 'alert') : ['rejected', 'paused', 'disabled'].includes(status) ? 'alert' : 'gold'
const reviewWord = (status: string) => status === 'listed' ? 'set' : status === 'missing' ? 'not added' : ['received', 'pending', 'unsubmitted'].includes(status) ? 'in review' : status

function WhatsAppPanel() {
  const { data: wa, loaded, error } = useSWRLite('admin:whatsapp', () => adminApi<WaStatus>('GET', '/api/admin/whatsapp'), [])
  const [to, setTo] = useState('')
  const [kind, setKind] = useState<typeof TEST_KINDS[number]['id']>('request')
  const [lang, setLang] = useState<'fr' | 'en'>('fr')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  if (!loaded) return <Skeleton height="210px" style={{ marginBottom: '22px' }} />
  if (error || !wa) return null
  const live = wa.connected && wa.approved === wa.required
  const reach = wa.businesses.filter((b) => b.number && !b.off).length
  const noNumber = wa.businesses.filter((b) => !b.number)
  const off = wa.businesses.filter((b) => b.number && b.off)
  const test = async () => {
    if (busy || !to.trim()) return
    setBusy(true); setResult(null)
    try {
      const r = await adminApi<{ to: string }>('POST', '/api/admin/whatsapp', { to, kind, lang })
      setResult({ ok: true, text: `Sent to ${r.to}. It appears in the list below.` })
    } catch (e) { setResult({ ok: false, text: (e as Error).message }) }
    setBusy(false)
  }
  return (
    <>
      <SectionTitle action={<Chip tone={live ? 'green' : wa.connected ? 'gold' : 'neutral'}>{live ? 'Live' : wa.connected ? `In review · ${wa.approved} of ${wa.required}` : 'Not connected'}</Chip>}>
        WhatsApp alerts to partners
      </SectionTitle>
      <div className="pf-glass" style={{ ...glass, padding: '4px 18px', marginBottom: '22px' }}>
        <SettingRow first icon={<MessageCircle size={16} strokeWidth={1.75} />} label="Twilio"
          value={wa.connected ? `Sends from ${wa.sender}` : `Missing in Vercel: ${wa.missing.join(', ')}`}
          control={<Chip tone={wa.connected ? 'green' : 'alert'}>{wa.connected ? 'Connected' : 'Not connected'}</Chip>} />

        {wa.connected && (
          <SettingRow label="When a partner replies" value={wa.replies ? 'Answered once a day, and shown in the list below' : 'Missing in Vercel: TWILIO_AUTH_TOKEN'}
            control={<Chip tone={wa.replies ? 'green' : 'neutral'}>{wa.replies ? 'Auto-reply on' : 'Not set'}</Chip>} />
        )}

        {wa.connected && (
          <div style={{ padding: '12px 0', borderTop: '1px solid var(--pf-border)' }}>
            <div style={{ ...eyebrow, marginBottom: '8px' }}>Messages</div>
            {wa.templatesError
              ? <span role="alert" style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-alert)' }}>Could not read the templates: {wa.templatesError}</span>
              : MESSAGES.map((m) => {
                const both = wa.templates.filter((t) => t.name === m.name)
                if (both.length === 0) return null
                return (
                  <div key={m.name} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '5px 0', flexWrap: 'wrap' }}>
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)', flex: '1 1 10rem' }}>{m.label}</span>
                    {both.map((t) => <Chip key={t.lang} tone={reviewTone(t.status, t.optional)}>{t.lang} · {reviewWord(t.status)}</Chip>)}
                  </div>
                )
              })}
          </div>
        )}

        <div style={{ padding: '12px 0', borderTop: '1px solid var(--pf-border)' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px', marginBottom: noNumber.length || off.length ? '8px' : 0 }}>
            <span style={eyebrow}>Businesses reached</span>
            <span style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>{reach} of {wa.businesses.length}</span>
          </div>
          {(noNumber.length > 0 || off.length > 0) && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {noNumber.map((b) => <Link key={b.id} href={`/admin/companies/${b.id}`} style={missingLink}>{b.name} · add a number</Link>)}
              {off.map((b) => <Link key={b.id} href={`/admin/companies/${b.id}`} style={{ ...missingLink, borderStyle: 'solid', color: 'var(--pf-faint)' }}>{b.name} · switched off</Link>)}
            </div>
          )}
        </div>

        {wa.connected && (
          <div style={{ padding: '12px 0', borderTop: '1px solid var(--pf-border)' }}>
            <div style={{ ...eyebrow, marginBottom: '8px' }}>Send a test</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <input type="tel" aria-label="WhatsApp number for the test" placeholder="+221 77 123 45 67" value={to} onChange={(e) => setTo(e.target.value)} style={{ ...inputStyle, width: '12.5rem' }} />
              <Segmented label="Message" value={kind} onChange={setKind} options={[...TEST_KINDS]} />
              <Segmented label="Language" value={lang} onChange={setLang} options={[{ id: 'fr', label: 'FR' }, { id: 'en', label: 'EN' }]} />
              <PrimaryButton onClick={test} disabled={busy || !to.trim()}>{busy ? 'Sending…' : 'Send test'}</PrimaryButton>
            </div>
            {result && <p role={result.ok ? 'status' : 'alert'} style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', margin: '10px 0 0', color: result.ok ? 'var(--pf-success)' : 'var(--pf-alert)' }}>{result.text}</p>}
          </div>
        )}
      </div>
    </>
  )
}
const missingLink: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-gold)', textDecoration: 'none', padding: '5px 11px', borderRadius: '999px', border: '1px dashed var(--pf-border-strong)' }

function EmailsSkeleton() {
  return (
    <div className="pf-in">
      <Skeleton height="74px" style={{ maxWidth: '30rem', marginBottom: '22px' }} />
      <Skeleton height="420px" />
    </div>
  )
}

export default function AdminEmailsPage() {
  const [status, setStatus] = useState<Status | 'all'>('all')
  const [channel, setChannel] = useState<Row['channel'] | 'all'>('all')
  const [q, setQ] = useState('')

  // Cached across visits (stale-while-revalidate); a failed read surfaces as `error`.
  const { data, loaded, error: loadError } = useSWRLite('admin:emails', async (): Promise<Row[]> => {
    const token = await auth.currentUser?.getIdToken()
    const res = await fetch('/api/admin/emails', { headers: { authorization: `Bearer ${token ?? ''}` } })
    const data = await res.json().catch(() => null) as { ok?: boolean; rows?: Row[]; error?: string; reason?: string } | null
    if (!res.ok || !data?.ok) throw new Error(data?.error ? `${data.error}${data.reason ? ` — ${data.reason}` : ''}` : `HTTP ${res.status}`)
    return data.rows ?? []
  }, [])
  const rows: Row[] = data ?? []
  const error = loadError ? (loadError instanceof Error ? loadError.message : String(loadError)) : ''

  if (!loaded) return <EmailsSkeleton />

  const needle = q.trim().toLowerCase()
  const visible = rows.filter((r) => {
    if (status !== 'all' && statusOf(r).status !== status) return false
    if (channel !== 'all' && r.channel !== channel) return false
    if (needle && ![r.to, r.title, r.bookingId, r.kind, r.event, r.reason, r.body].some(v => String(v || '').toLowerCase().includes(needle))) return false
    return true
  })
  // What a partner wrote back is in the list, not in the sent count.
  const counts = rows.reduce((m, r) => { if (r.kind !== 'wa_reply') m[statusOf(r).status]++; return m }, { sent: 0, skipped: 0, failed: 0 } as Record<Status, number>)

  return (
    <div className="pf-in">
      <ScreenHeader label="Palmera HQ" title="Notifications" intro="The last 200 messages Palmera sent, skipped or failed to send, and why." />

      <WhatsAppPanel />

      <AppInvitesPanel />
      <WatchersPanel />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 11rem), 1fr))', gap: '12px', marginBottom: '16px' }}>
        {(['sent', 'skipped', 'failed'] as Status[]).map((s) => (
          <div key={s} className={`pf-glass${s === 'failed' && counts.failed > 0 ? ' pf-glass-gold' : ''}`} style={glass}>
            <div style={eyebrow}>{s}</div>
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: '28px', color: s === 'failed' && counts.failed > 0 ? 'var(--pf-alert)' : 'var(--pf-text)', marginTop: '6px' }}>{counts[s]}</div>
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)', marginTop: '6px' }}>of the last {rows.length}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
        {/* SearchInput flexes along its parent's main axis — in this column
            it would stretch tall, so give it a row to size against. */}
        <div style={{ display: 'flex' }}>
          <SearchInput value={q} onChange={setQ} placeholder="Search — address, title, booking id, kind, reason…" />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <span style={{ ...eyebrow, marginRight: '2px' }}>Status</span>
          {(['sent', 'skipped', 'failed'] as Status[]).map((s) => (
            <FilterChip key={s} active={status === s} onClick={() => setStatus(status === s ? 'all' : s)}>{s}</FilterChip>
          ))}
          <span style={{ ...eyebrow, margin: '0 2px 0 10px' }}>Channel</span>
          {(['email', 'whatsapp'] as const).map((c) => (
            <FilterChip key={c} active={channel === c} onClick={() => setChannel(channel === c ? 'all' : c)}>{c === 'email' ? 'Email' : 'WhatsApp'}</FilterChip>
          ))}
          <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)' }}>{visible.length} of {rows.length}</span>
        </div>
      </div>

      {error ? (
        <EmptyState icon={<Mail size={22} strokeWidth={1.75} />} title="Could not load the log" body={error} />
      ) : visible.length === 0 ? (
        <EmptyState icon={<Mail size={22} strokeWidth={1.75} />} title={rows.length === 0 ? 'Nothing sent yet' : 'Nothing matches'} body={rows.length === 0 ? 'Rows appear here as soon as the notify routes send, skip or fail a mail.' : 'Try clearing the filter or the search.'} />
      ) : (
        <div className="pf-glass" style={{ ...glass, padding: '8px' }}>
          {/* Header row — the columns the eye scans: when · kind · to · booking · status */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(7rem, 0.9fr) minmax(8rem, 1fr) minmax(8rem, 1fr) minmax(10rem, 1.6fr) minmax(8rem, 1.4fr)', gap: '12px', padding: '6px 12px 10px', borderBottom: '1px solid var(--pf-border)' }}>
            {['When', 'Kind', 'To', 'Booking / title', 'Status'].map((h) => <span key={h} style={eyebrow}>{h}</span>)}
          </div>
          {visible.map((r, i) => {
            const s = statusOf(r)
            const when = r.sentAt ? new Date(r.sentAt) : null
            return (
              <div key={r.id} className="pf-note" style={{ display: 'grid', gridTemplateColumns: 'minmax(7rem, 0.9fr) minmax(8rem, 1fr) minmax(8rem, 1fr) minmax(10rem, 1.6fr) minmax(8rem, 1.4fr)', gap: '12px', alignItems: 'center', padding: '10px 12px', borderTop: i > 0 ? '1px solid var(--pf-border)' : 'none', animationDelay: `${Math.min(i * 20, 400)}ms` }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-text)', fontSize: '12px' }}>{when ? timeAgo(when) : '—'}</div>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10px', color: 'var(--pf-faint)', marginTop: '2px' }}>{when ? formatDate(when.toISOString()) : ''}</div>
                </div>
                <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-text)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.kind}>
                  {r.channel === 'whatsapp' && <span style={{ color: 'var(--pf-gold)' }}>WhatsApp · </span>}{kindOf(r)}{r.via ? <span style={{ color: 'var(--pf-faint)' }}> · {r.via}</span> : null}
                </div>
                <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.to || '—'}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title || '—'}</div>
                  {r.bookingId && <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10px', color: 'var(--pf-faint)', marginTop: '2px' }}>{r.bookingId}</div>}
                  {r.body && <div style={{ fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-muted)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.body}>“{r.body}”</div>}
                </div>
                <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Chip tone={r.kind === 'wa_reply' ? 'gold' : TONE[s.status]}>{s.chip}</Chip>
                  {s.status !== 'sent' && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: s.status === 'failed' ? 'var(--pf-alert)' : 'var(--pf-faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={s.label}>{s.label.replace(/^(failed|skipped): /, '')}</span>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
