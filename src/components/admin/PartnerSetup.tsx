'use client'
// Admin tools for setting a partner up on their behalf:
//   AddPartnerDialog — a new partner (contact person + first business), or a
//                      further business under a partner who already exists
//   PersonEditor     — the contact person and their login
//   PayoutEditor     — where the business is paid
// The first two save through /api/admin/partners (the rules only let a
// partner write their own docs); payout details save directly, which the
// rules allow an admin to do.
import { useEffect, useId, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { resetPassword } from '@/lib/auth'
import { setPayoutProfile } from '@/lib/firestore'
import { getEnabledCategories, getEnabledCities } from '@/lib/config'
import { useEscape } from '@/lib/use-escape'
import { PrimaryButton, GhostButton, fieldStyle, fieldLabel, card, Switch, SettingRow } from '@/components/partner/ui'
import type { CompanyPayoutProfile, Provider } from '@/lib/schema'

const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)', lineHeight: 1.55, margin: 0 }
const errText: React.CSSProperties = { ...small, color: 'var(--pf-alert)' }
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '0 14px' }

function Input({ label, value, onChange, hint, type = 'text', placeholder, autoFocus, maxLength = 160 }: {
  label: string; value: string; onChange: (v: string) => void; hint?: string
  type?: string; placeholder?: string; autoFocus?: boolean; maxLength?: number
}) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} style={fieldLabel}>{label}</label>
      <input id={id} type={type} value={value} placeholder={placeholder} autoFocus={autoFocus} maxLength={maxLength}
        aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => onChange(e.target.value)} style={fieldStyle} />
      {hint && <p id={`${id}-hint`} style={{ ...small, fontSize: '11px', color: 'var(--pf-faint)', marginTop: '5px' }}>{hint}</p>}
    </div>
  )
}

function Select({ label, value, onChange, options, empty = 'Choose later' }: { label: string; value: string; onChange: (v: string) => void; options: { id: string; name: string }[]; empty?: string | null }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} style={fieldLabel}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} style={fieldStyle}>
        {empty && <option value="">{empty}</option>}
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </div>
  )
}

// ── New partner / new business ──────────────────────────────────────────────
export function AddPartnerDialog({ owner, onClose, onCreated }: {
  /** Set to add a business under this existing partner; omit for a new partner. */
  owner?: { uid: string; name: string }
  onClose: () => void
  onCreated: (companyId: string) => void
}) {
  const titleId = useId()
  const [person, setPerson] = useState({ fullName: '', role: '', primaryPhone: '', email: '' })
  const [company, setCompany] = useState({ name: '', category: '', city: '' })
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([])
  const [cities, setCities] = useState<{ id: string; name: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEscape(busy ? undefined : onClose)

  useEffect(() => {
    getEnabledCategories().then(setCategories).catch(() => {})
    getEnabledCities().then(setCities).catch(() => {})
  }, [])

  const ready = !!company.name.trim() && (!!owner || !!person.fullName.trim())
  const submit = async () => {
    if (!ready || busy) return
    setBusy(true); setError('')
    try {
      const body = owner
        ? { action: 'add_company', providerId: owner.uid, company }
        : { action: 'create', person, company }
      const r = await adminApi<{ companyId: string }>('POST', '/api/admin/partners', body)
      onCreated(r.companyId)
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  return (
    <div onClick={() => { if (!busy) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'var(--db-overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <form role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); submit() }}
        style={{ width: '100%', maxWidth: '34rem', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', background: 'var(--db-bg-modal)', border: '1px solid var(--pf-border-strong)', borderRadius: '16px', padding: '24px', boxShadow: '0 24px 48px rgba(0,0,0,0.45)' }}>
        <h2 id={titleId} style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.125rem', fontWeight: 400, letterSpacing: '0.03em', margin: '0 0 6px' }}>
          {owner ? `Add a company for ${owner.name}` : 'Add a partner'}
        </h2>
        <p style={small}>
          {owner
            ? 'It starts empty and inactive. You fill in the rest on the next screen.'
            : 'Creates their account and first company. Nothing is live until you publish a listing, and the partner still signs the agreement themselves.'}
        </p>

        {!owner && (
          <>
            <div style={grid}>
              <Input label="Contact person *" value={person.fullName} onChange={(v) => setPerson((p) => ({ ...p, fullName: v }))} placeholder="Full name" autoFocus />
              <Input label="Role" value={person.role} onChange={(v) => setPerson((p) => ({ ...p, role: v }))} placeholder="Owner, manager…" />
            </div>
            <div style={grid}>
              <Input label="Phone" type="tel" value={person.primaryPhone} onChange={(v) => setPerson((p) => ({ ...p, primaryPhone: v }))} placeholder="+221…" maxLength={40} />
              <Input label="Login email" type="email" value={person.email} onChange={(v) => setPerson((p) => ({ ...p, email: v }))} placeholder="name@business.com" maxLength={254}
                hint="They sign in with this. Leave it blank if you don’t have it yet." />
            </div>
          </>
        )}

        <Input label="Company name *" value={company.name} onChange={(v) => setCompany((c) => ({ ...c, name: v }))} placeholder="The name guests know" autoFocus={!!owner} maxLength={120} />
        <div style={grid}>
          <Select label="Category" value={company.category} onChange={(v) => setCompany((c) => ({ ...c, category: v }))} options={categories} />
          <Select label="City" value={company.city} onChange={(v) => setCompany((c) => ({ ...c, city: v }))} options={cities} />
        </div>

        {error && <p role="alert" style={{ ...errText, marginTop: '14px' }}>{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '22px', flexWrap: 'wrap' }}>
          <GhostButton onClick={onClose} disabled={busy}>Cancel</GhostButton>
          <PrimaryButton type="submit" disabled={!ready || busy}>{busy ? 'Creating…' : owner ? 'Add company' : 'Create partner'}</PrimaryButton>
        </div>
      </form>
    </div>
  )
}

// ── The contact person and their login ──────────────────────────────────────
interface Login { exists: boolean; email: string | null; emailVerified: boolean; disabled: boolean; hasPassword: boolean; lastSignIn: string | null }

export function PersonEditor({ provider, onSaved }: { provider: Provider; onSaved: (patch: Partial<Provider>) => void }) {
  const initial = () => ({
    fullName: provider.fullName || '', role: provider.role || '', primaryPhone: provider.primaryPhone || '',
    whatsapp: provider.whatsapp || '', country: provider.country || '', email: provider.email || '',
  })
  const [form, setForm] = useState(initial)
  const [login, setLogin] = useState<Login | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [mailState, setMailState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const set = (k: keyof ReturnType<typeof initial>, v: string) => setForm((f) => ({ ...f, [k]: v }))
  // The partner's own switch (their Settings › Notifications), set for them.
  const waOn = provider.notificationPrefs?.whatsapp !== false
  const setWhatsApp = async (on: boolean) => {
    setError('')
    try {
      await adminApi('POST', '/api/admin/partners', { action: 'update_person', uid: provider.uid, patch: { whatsappAlerts: on } })
      onSaved({ notificationPrefs: { ...(provider.notificationPrefs || {}), whatsapp: on } })
    } catch (e) { setError((e as Error).message) }
  }

  const loadLogin = () => adminApi<{ login: Login }>('GET', `/api/admin/partners?uid=${encodeURIComponent(provider.uid)}`)
    .then((r) => setLogin(r.login)).catch(() => setLogin(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadLogin() }, [provider.uid])

  const saved = initial()
  const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some((k) => form[k].trim() !== saved[k].trim())
  const emailChanging = form.email.trim().toLowerCase() !== (provider.email || '').toLowerCase()

  const save = async () => {
    if (!dirty || busy) return
    if (emailChanging && provider.email && !window.confirm(`Change this partner’s login from ${provider.email} to ${form.email.trim()}? They will sign in with the new address from now on.`)) return
    setBusy(true); setError(''); setNote('')
    try {
      const patch = { ...form, ...(emailChanging ? {} : { email: undefined }) }
      await adminApi('POST', '/api/admin/partners', { action: 'update_person', uid: provider.uid, patch })
      onSaved({ fullName: form.fullName.trim(), role: form.role.trim(), primaryPhone: form.primaryPhone.trim(), whatsapp: form.whatsapp.trim(), country: form.country.trim().toUpperCase(), email: form.email.trim().toLowerCase() })
      setNote('Saved'); setMailState('idle')
      await loadLogin()
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }

  const sendLink = async () => {
    if (!login?.email || mailState === 'sending') return
    setMailState('sending')
    try { await resetPassword(login.email); setMailState('sent') } catch { setMailState('failed') }
  }

  const neverIn = !!login && !login.lastSignIn
  return (
    <div>
      <div style={grid}>
        <Input label="Full name" value={form.fullName} onChange={(v) => set('fullName', v)} />
        <Input label="Role" value={form.role} onChange={(v) => set('role', v)} placeholder="Owner, manager…" />
        <Input label="Phone" type="tel" value={form.primaryPhone} onChange={(v) => set('primaryPhone', v)} maxLength={40} />
        <Input label="WhatsApp" type="tel" value={form.whatsapp} onChange={(v) => set('whatsapp', v)} maxLength={40} />
        <Input label="Country" value={form.country} onChange={(v) => set('country', v)} placeholder="SN" maxLength={2} hint="Two-letter code." />
        <Input label="Login email" type="email" value={form.email} onChange={(v) => set('email', v)} maxLength={254}
          hint={provider.email ? 'Changing this changes what they sign in with.' : 'Add one so this partner can sign in.'} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '16px', flexWrap: 'wrap' }}>
        <PrimaryButton onClick={save} disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save contact person'}</PrimaryButton>
        {note && <span role="status" style={{ ...small, color: 'var(--pf-gold)' }}>✓ {note}</span>}
        {error && <span role="alert" style={errText}>{error}</span>}
      </div>

      <div style={{ ...card, marginTop: '18px', paddingTop: '4px', paddingBottom: '4px' }}>
        <SettingRow first label="Booking alerts on WhatsApp" value={waOn ? 'On' : 'Off'}
          control={<Switch label="Booking alerts on WhatsApp" on={waOn} onChange={setWhatsApp} />} />
      </div>

      <div style={{ ...card, marginTop: '18px' }}>
        <p style={{ ...small, color: 'var(--pf-text)', marginBottom: '6px' }}>
          {!login ? 'Checking their login…'
            : !login.email ? 'No login yet. Add a login email above so this partner can sign in.'
            : login.disabled ? `${login.email} · sign-in is disabled.`
            : neverIn ? `${login.email} · has not signed in yet.`
            : `${login.email} · last signed in ${new Date(login.lastSignIn!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.`}
        </p>
        {login?.email && !login.disabled && (
          <>
            <p style={{ ...small, marginBottom: '12px' }}>
              {neverIn
                ? 'Email them a link to choose their password. It works for about an hour; after that they can get a new one from “Forgot password” on the sign-in page.'
                : 'If they are locked out, email them a link to choose a new password.'}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <GhostButton tone="gold" onClick={sendLink} disabled={mailState === 'sending' || dirty}>
                {mailState === 'sending' ? 'Sending…' : neverIn ? 'Email the sign-in link' : 'Email a password link'}
              </GhostButton>
              {dirty && <span style={small}>Save your changes first.</span>}
              {mailState === 'sent' && <span role="status" style={{ ...small, color: 'var(--pf-gold)' }}>✓ Sent to {login.email}</span>}
              {mailState === 'failed' && <span role="alert" style={errText}>The email did not send. Try again in a minute.</span>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ── Where the business is paid ──────────────────────────────────────────────
const METHODS: { id: CompanyPayoutProfile['method']; name: string }[] = [
  { id: 'wave', name: 'Wave' }, { id: 'orange_money', name: 'Orange Money' }, { id: 'bank_transfer', name: 'Bank transfer' },
]

export function PayoutEditor({ companyId, profile, onSaved }: { companyId: string; profile: CompanyPayoutProfile | null; onSaved: (p: CompanyPayoutProfile) => void }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ method: profile?.method ?? 'wave' as CompanyPayoutProfile['method'], accountName: profile?.accountName ?? '', phone: profile?.phone ?? '', bankName: profile?.bankName ?? '', accountRef: profile?.accountRef ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mobile = form.method !== 'bank_transfer'
  const complete = !!form.accountName.trim() && (mobile ? !!form.phone.trim() : !!(form.bankName.trim() && form.accountRef.trim()))

  const save = async () => {
    if (!complete || busy) return
    setBusy(true); setError('')
    const data = {
      method: form.method, accountName: form.accountName.trim(),
      phone: mobile ? form.phone.trim() : null,
      bankName: mobile ? null : form.bankName.trim(),
      accountRef: mobile ? null : form.accountRef.trim(),
    }
    try {
      await setPayoutProfile(companyId, data)
      onSaved({ ...data, updatedAt: new Date() as unknown as CompanyPayoutProfile['updatedAt'] })
      setEditing(false)
    } catch { setError('The payout details did not save. Please try again.') }
    setBusy(false)
  }

  if (!editing) return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
      {profile ? (
        <p style={{ ...small, fontSize: '13px' }}>
          {METHODS.find((m) => m.id === profile.method)?.name}{' — '}{profile.accountName}{' · '}
          {profile.method === 'bank_transfer' ? `${profile.bankName} · ${profile.accountRef}` : profile.phone}
        </p>
      ) : (
        <p style={{ ...small, fontSize: '13px', color: 'var(--pf-faint)', fontStyle: 'italic' }}>Not provided yet. No payouts can be sent until this exists.</p>
      )}
      <GhostButton onClick={() => setEditing(true)}>{profile ? 'Edit' : 'Add payout details'}</GhostButton>
    </div>
  )
  return (
    <div>
      <p style={small}>Check these with the partner before saving. Payouts are sent to exactly what is written here.</p>
      <div style={grid}>
        <Select label="Method" value={form.method} onChange={(v) => setForm((f) => ({ ...f, method: (v || 'wave') as CompanyPayoutProfile['method'] }))} options={METHODS} empty={null} />
        <Input label="Account holder name" value={form.accountName} onChange={(v) => setForm((f) => ({ ...f, accountName: v }))} />
        {mobile
          ? <Input label="Mobile money number" type="tel" value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} placeholder="+221…" maxLength={40} />
          : <>
              <Input label="Bank" value={form.bankName} onChange={(v) => setForm((f) => ({ ...f, bankName: v }))} />
              <Input label="IBAN or account number" value={form.accountRef} onChange={(v) => setForm((f) => ({ ...f, accountRef: v }))} maxLength={60} />
            </>}
      </div>
      {error && <p role="alert" style={{ ...errText, marginTop: '12px' }}>{error}</p>}
      <div style={{ display: 'flex', gap: '10px', marginTop: '16px', flexWrap: 'wrap' }}>
        <PrimaryButton onClick={save} disabled={!complete || busy}>{busy ? 'Saving…' : 'Save payout details'}</PrimaryButton>
        <GhostButton onClick={() => { setEditing(false); setError('') }} disabled={busy}>Cancel</GhostButton>
      </div>
    </div>
  )
}
