'use client'
// Admin view of the partner intake form for one company: make the link to
// send, see whether it came back, read the answers and photos.
// (Server side: src/lib/partner-intake.ts, through /api/admin/partners.)
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { PrimaryButton, GhostButton, Chip, card } from '@/components/partner/ui'
import { SectionHeading, Field, Grid } from '@/app/admin/ui'
import type { IntakeView } from '@/lib/partner-intake'

type Form = IntakeView & { createdAt: string | null; linkActive: boolean }
const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)', lineHeight: 1.6, margin: '0 0 14px' }
const TIER: Record<string, string> = { flexible: 'Up to 24 hours before', moderate: 'Up to 48 hours before', strict: 'Up to 3 days before', firm: 'Up to 5 days before', week: 'Up to 7 days before', two_weeks: 'Up to 14 days before', month: 'Up to 30 days before', non_refundable: 'Non-refundable' }
const UNIT: Record<string, string> = { person: 'per person', group: 'per group', night: 'per night', hour: 'per hour', request: 'on request' }
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const xof = (n: number | null) => (n == null ? '—' : `${new Intl.NumberFormat('fr-FR').format(n)} XOF`)

export default function PartnerFormPanel({ companyId }: { companyId: string }) {
  const [form, setForm] = useState<Form | null | undefined>(undefined)
  const [link, setLink] = useState('')
  const [lang, setLang] = useState<'fr' | 'en'>('fr')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const load = () => adminApi<{ form: Form | null }>('GET', `/api/admin/partners?intake=${encodeURIComponent(companyId)}`)
    .then((r) => setForm(r.form)).catch((e) => { setForm(null); setError((e as Error).message) })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [companyId])

  const create = async () => {
    if (busy) return
    if (form && form.status === 'open' && form.linkActive && !window.confirm('This replaces the link you made before: the old one stops working. Continue?')) return
    setBusy(true); setError(''); setCopied(false)
    try {
      const r = await adminApi<{ url: string }>('POST', '/api/admin/partners', { action: 'intake_link', companyId, lang })
      setLink(r.url); await load()
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* select and copy by hand */ } }

  const a = form?.answers
  return (
    <div>
      <SectionHeading>Partner form</SectionHeading>
      <p style={small}>
        A short form the business fills in itself, on its phone, with no login: booking WhatsApp, what it offers and its prices, check-in and check-out, extra guest prices, cancellation terms, logo and photos.
        Make a link, send it by WhatsApp, and the answers appear here. Photos go into this company’s photo library.
      </p>

      <div style={{ ...card, marginBottom: '18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
          {form === undefined ? <Chip tone="neutral">Checking…</Chip>
            : !form ? <Chip tone="neutral">No form sent yet</Chip>
            : form.status === 'submitted' ? <Chip tone="green">Received {day(form.submittedAt)}</Chip>
            : form.updatedAt && form.updatedAt !== form.createdAt ? <Chip tone="gold">Started, not sent yet</Chip>
            : <Chip tone="gold">Link made {day(form.createdAt)}, not opened yet</Chip>}
          {form && form.status === 'open' && !form.linkActive && <Chip tone="alert">Link expired</Chip>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <label style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)' }}>
            Form opens in{' '}
            <select value={lang} onChange={(e) => setLang(e.target.value === 'en' ? 'en' : 'fr')} style={{ minHeight: '36px', borderRadius: '8px', border: '1px solid var(--pf-border)', background: 'var(--pf-bg)', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '13px', padding: '0 8px' }}>
              <option value="fr">French</option><option value="en">English</option>
            </select>
          </label>
          <PrimaryButton onClick={create} disabled={busy}>{busy ? 'Making the link…' : form ? 'Make a new link' : 'Make the form link'}</PrimaryButton>
        </div>
        {link && (
          <div style={{ marginTop: '14px' }}>
            <p style={{ ...small, color: 'var(--pf-text)', margin: '0 0 8px' }}>Send this link to the business. It is shown only now; if you lose it, make a new one. It works for 60 days.</p>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch', flexWrap: 'wrap' }}>
              <code style={{ flex: '1 1 16rem', minWidth: 0, padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--pf-border)', background: 'var(--pf-card)', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '12px', overflowWrap: 'anywhere' }}>{link}</code>
              <GhostButton tone="gold" onClick={copy}>{copied ? '✓ Copied' : 'Copy link'}</GhostButton>
            </div>
          </div>
        )}
        {error && <p role="alert" style={{ ...small, color: 'var(--pf-alert)', margin: '12px 0 0' }}>{error}</p>}
      </div>

      {form && a && (form.status === 'submitted' || a.whatsapp || a.offers.length > 0 || form.files.photos.length > 0) && (
        <>
          <Grid>
            <Field label="Booking WhatsApp" value={a.whatsapp} />
            <Field label="Check-in from" value={a.checkIn} />
            <Field label="Check-out by" value={a.checkOut} />
            <Field label="Cancellation" value={a.cancellation ? `${TIER[a.cancellation] ?? a.cancellation}${a.cancellationNote ? `. ${a.cancellationNote}` : ''}` : a.cancellationNote} />
          </Grid>
          <SectionHeading>What they offer</SectionHeading>
          {a.offers.length === 0 ? <p style={small}>Nothing listed.</p> : (
            <ul style={{ listStyle: 'none', margin: '0 0 8px', padding: 0 }}>
              {a.offers.map((o, i) => (
                <li key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', padding: '9px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>
                  <span>{o.name || 'Unnamed'}</span>
                  <span style={{ color: 'var(--pf-muted)', whiteSpace: 'nowrap' }}>{o.unit === 'request' ? 'Price on request' : `${xof(o.price)} ${UNIT[o.unit] ?? ''}`}</span>
                </li>
              ))}
            </ul>
          )}
          {a.extraGuests.length > 0 && (
            <>
              <SectionHeading>Extra guests, per night</SectionHeading>
              <ul style={{ listStyle: 'none', margin: '0 0 8px', padding: 0 }}>
                {a.extraGuests.map((g, i) => (
                  <li key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', padding: '9px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>
                    <span>{g.who || 'Unnamed'}</span><span style={{ color: 'var(--pf-muted)' }}>{g.price === 0 ? 'Free' : xof(g.price)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {a.notes && (<><SectionHeading>Their notes</SectionHeading><p style={{ ...small, color: 'var(--pf-text)', whiteSpace: 'pre-wrap' }}>{a.notes}</p></>)}
          <SectionHeading>Logo and photos · {form.files.photos.length}</SectionHeading>
          {!form.files.logo && form.files.photos.length === 0 ? <p style={small}>None sent.</p> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(6.5rem, 1fr))', gap: '8px' }}>
              {form.files.logo && <a href={form.files.logo} target="_blank" rel="noopener noreferrer" title="Logo"><img src={form.files.logo} alt="Logo" style={{ width: '100%', aspectRatio: '1', objectFit: 'contain', background: '#fff', borderRadius: '10px', border: '1px solid var(--pf-gold)' }} /></a>}
              {form.files.photos.map((u, i) => (
                <a key={u} href={u} target="_blank" rel="noopener noreferrer"><img src={u} alt={`Photo ${i + 1}`} loading="lazy" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: '10px', border: '1px solid var(--pf-border)', display: 'block' }} /></a>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
