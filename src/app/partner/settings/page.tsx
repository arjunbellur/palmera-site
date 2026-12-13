'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { usePartner } from '../PartnerContext'
import { t } from '../i18n'
import { useTheme } from '@/lib/theme'
import { formatDate } from '@/lib/money'
import { changePassword, resendVerification, refreshVerified } from '@/lib/auth'
import { auth } from '@/lib/firebase'
import { MailCheck, MailWarning, Mail, MessageCircle, Languages, Wallet, Sparkles } from 'lucide-react'
import { updateProvider, updateCompany, getPayoutProfile, setPayoutProfile, getExperiencesByCompany, updateExperience, syncListingWhatsapp, getCompanyAdmin, getStaffByCompany, inviteStaff, revokeStaff } from '@/lib/firestore'
import { getEnabledCategories, getEnabledCities } from '@/lib/config'
import { useSWRLite } from '@/lib/swr-lite'
import type { CompanyPayoutProfile } from '@/lib/schema'
import { MAIN_CATEGORIES, type MainCategoryId } from '@/lib/categories'
import PhotoUpload from '@/components/dashboard/PhotoUpload'
import GalleryUpload from '@/components/dashboard/GalleryUpload'
import { ScreenHeader, SectionTitle, card, cardShape, eyebrow, GhostButton, PrimaryButton, bodyText, Chip, Switch, Segmented, SettingRow } from '@/components/partner/ui'
import { alertWhatsApp, prettyPhone, SUPPORT_EMAIL } from '@/lib/contact'

const inputStyle: React.CSSProperties = { width: '100%', background: 'var(--pf-card)', border: '1px solid var(--pf-border)', borderRadius: '10px', padding: '9px 13px', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', boxSizing: 'border-box' }

type PoMethod = CompanyPayoutProfile['method']
/** A card that holds a list of setting rows. */
const listShape: React.CSSProperties = { padding: '4px 18px', borderRadius: '16px' }
/** A value that is also the way to change it. */
const linkValue: React.CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '11.5px', textDecoration: 'underline', textUnderlineOffset: '3px' }

const EMPTY_CO = { name: '', legalName: '', category: '', categories: [] as MainCategoryId[], city: '', address: '', mapsLink: '', websiteOrSocial: '', phone: '', whatsapp: '', email: '', instagram: '', tiktok: '', description: '' }

export default function SettingsScreen() {
  const router = useRouter()
  const { uid, provider, email, company, companies, locale, setLocale, setCompanyId, refresh, startTour } = usePartner()
  const { theme, toggle } = useTheme()
  const L = (k: string) => t(locale, k)
  // Notifications: the switches live on the provider, absent = on.
  const prefs = provider?.notificationPrefs || {}
  const setPref = async (patch: Partial<NonNullable<typeof prefs>>) => {
    await updateProvider(uid, { notificationPrefs: { ...prefs, ...patch } })
    await refresh()
  }
  const waNumber = alertWhatsApp(provider, company)
  const [logo, setLogo] = useState(provider?.logo || '')

  // Airbnb "Menu" pattern: a grouped link list; each row opens ONE focused
  // section. null = the menu. Deep-linkable via ?s=payout etc.
  const [section, setSection] = useState<string | null>(null)
  const [verified, setVerified] = useState<boolean | null>(null)
  const [verifyMsg, setVerifyMsg] = useState('')
  useEffect(() => { setVerified(auth.currentUser?.emailVerified ?? null) }, [])
  useEffect(() => {
    const sParam = new URLSearchParams(window.location.search).get('s')
    if (sParam) setSection(sParam)
  }, [])

  // Company profile editing — the onboarding info a graduated partner could
  // no longer reach anywhere (Jordan's catch).
  const [coEditing, setCoEditing] = useState(false)
  const [coSaving, setCoSaving] = useState(false)
  const [coSaved, setCoSaved] = useState(false)
  const [coForm, setCoForm] = useState(EMPTY_CO)
  // Read-on-mount data is cached across visits (stale-while-revalidate).
  const companyId = company?.id
  const { data: cfg } = useSWRLite('settings:config', async () => {
    const [cats, cities] = await Promise.all([getEnabledCategories(), getEnabledCities()])
    return { cats, cities }
  }, [])
  const cats = cfg?.cats ?? []
  const cities = cfg?.cities ?? []

  // Payout details — the partner's own, per company (Jordan: biggest omission).
  const [poEditing, setPoEditing] = useState(false)
  const [poSaved, setPoSaved] = useState(false)
  const [po, setPo] = useState<{ method: PoMethod; accountName: string; phone: string; bankName: string; accountRef: string }>({
    method: 'wave', accountName: '', phone: '', bankName: '', accountRef: '',
  })
  const { data: poLoaded, setData: setPoLoaded } = useSWRLite(companyId ? `settings:payout:${companyId}` : null, () => getPayoutProfile(companyId!), [companyId])
  // The real commission rate lives in companies/{id}/private/admin — never hardcode it.
  const { data: adm } = useSWRLite(companyId ? `settings:admin:${companyId}` : null, () => getCompanyAdmin(companyId!).catch(() => null), [companyId])
  const rate = typeof adm?.commissionRate === 'number' ? adm.commissionRate : null
  const [inv, setInv] = useState({ name: '', email: '' })
  const [invBusy, setInvBusy] = useState(false)
  const { data: staff, reload: loadStaff } = useSWRLite(section === 'team' && companyId && uid ? `settings:staff:${companyId}` : null,
    () => getStaffByCompany(uid, companyId!).catch(e => { console.error('staff load failed:', e); return [] }), [uid, companyId])

  // Contact & hours — light operational info Jordan asked for.
  const [contact, setContact] = useState({ phone: '', whatsapp: '', hours: '', opsName: '', opsWa: '' })
  const [contactSaved, setContactSaved] = useState(false)

  // Change password — reauthenticates with the current one, then updates.
  const [pwOpen, setPwOpen] = useState(false)
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [pwBusy, setPwBusy] = useState(false)
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const savePassword = async () => {
    setPwMsg(null)
    if (pw.next.length < 6) { setPwMsg({ ok: false, text: L('pw_short') }); return }
    if (pw.next !== pw.confirm) { setPwMsg({ ok: false, text: L('pw_mismatch') }); return }
    setPwBusy(true)
    try {
      await changePassword(pw.current, pw.next)
      setPw({ current: '', next: '', confirm: '' })
      setPwOpen(false)
      setPwMsg({ ok: true, text: L('pw_saved') })
      setTimeout(() => setPwMsg(null), 3000)
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code
      setPwMsg({ ok: false, text: code === 'auth/wrong-password' || code === 'auth/invalid-credential' ? L('pw_wrong') : L('pw_error') })
    }
    setPwBusy(false)
  }

  // Seed the payout form from the stored profile (cached, then fresh).
  useEffect(() => {
    const p = poLoaded
    if (p) setPo({ method: p.method, accountName: p.accountName || '', phone: p.phone || '', bankName: p.bankName || '', accountRef: p.accountRef || '' })
  }, [poLoaded])

  useEffect(() => {
    if (!company?.id) return
    const ops = (company.operations as Record<string, unknown>) || {}
    setContact({
      phone: company.phone || '',
      whatsapp: company.whatsapp || '',
      hours: String(ops.businessHours || ''),
      opsName: String(ops.opsContactName || ''),
      opsWa: String(ops.opsContactWhatsapp || ''),
    })
    setCoForm({
      name: company.name || '', legalName: company.legalName || '',
      category: company.category || '', categories: Array.isArray(company.categories) ? company.categories : [], city: company.city || '',
      address: company.address || '', mapsLink: company.mapsLink || '',
      websiteOrSocial: company.websiteOrSocial || '',
      phone: company.phone || '', whatsapp: company.whatsapp || '', email: company.email || '',
      instagram: company.instagram || '', tiktok: company.tiktok || '', description: company.description || '',
    })
    setCoEditing(false)
  }, [company?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveCompany = async () => {
    if (!company?.id || !coForm.name.trim()) return
    setCoSaving(true)
    const renamed = coForm.name.trim() !== (company.name || '')
    await updateCompany(company.id, {
      name: coForm.name.trim(), legalName: coForm.legalName.trim(),
      category: coForm.category, categories: coForm.categories, city: coForm.city,
      address: coForm.address.trim(),
      mapsLink: coForm.mapsLink.trim() || null,
      websiteOrSocial: coForm.websiteOrSocial.trim() || null,
      phone: coForm.phone.trim(), whatsapp: coForm.whatsapp.trim(),
      email: coForm.email.trim() || null, instagram: coForm.instagram.trim() || null, tiktok: coForm.tiktok.trim() || null,
      description: coForm.description.trim() || null,
    })
    // Rename fanout: experiences carry a denormalized display name the app
    // shows; without Cloud Functions we update the company's own listings here.
    if (renamed) {
      const exps = await getExperiencesByCompany(uid, company.id)
      await Promise.all(exps.map(e => updateExperience(e.id!, { provider: coForm.name.trim() })))
    }
    await refresh()
    setCoSaving(false); setCoEditing(false)
    setCoSaved(true); setTimeout(() => setCoSaved(false), 2500)
  }

  // Company photos auto-persist on upload, then refresh so the pill updates.
  const persistCoPhotos = async (patch: Record<string, unknown>) => {
    if (!company?.id) return
    await updateCompany(company.id, patch)
    await refresh()
  }

  const isMobileMoney = po.method !== 'bank_transfer'
  const poComplete = !!po.accountName && (isMobileMoney ? !!po.phone : !!(po.bankName && po.accountRef))

  const savePo = async () => {
    if (!company?.id || !poComplete) return
    const data = {
      method: po.method, accountName: po.accountName.trim(),
      phone: isMobileMoney ? po.phone.trim() : null,
      bankName: !isMobileMoney ? po.bankName.trim() : null,
      accountRef: !isMobileMoney ? po.accountRef.trim() : null,
    }
    await setPayoutProfile(company.id, data)
    setPoLoaded({ ...data, updatedAt: new Date() as unknown as CompanyPayoutProfile['updatedAt'] })
    setPoEditing(false); setPoSaved(true); setTimeout(() => setPoSaved(false), 2500)
  }

  const saveContact = async () => {
    if (!company?.id) return
    // The apps read the booking WhatsApp from each listing, not the company.
    if (contact.whatsapp.trim() !== (company.whatsapp || '')) {
      await syncListingWhatsapp(company.id, await getExperiencesByCompany(uid, company.id), contact.whatsapp)
    }
    await updateCompany(company.id, {
      phone: contact.phone.trim(), whatsapp: contact.whatsapp.trim(),
      operations: {
        ...((company.operations as Record<string, unknown>) || {}),
        businessHours: contact.hours.trim(),
        opsContactName: contact.opsName.trim(),
        opsContactWhatsapp: contact.opsWa.trim(),
      },
    })
    await refresh()
    setContactSaved(true); setTimeout(() => setContactSaved(false), 2500)
  }

  const mask = (s: string) => (s.length > 4 ? `${s.slice(0, 3)} ••• ${s.slice(-2)}` : s)
  const methodLabel: Record<PoMethod, string> = { wave: L('po_wave'), orange_money: L('po_om'), bank_transfer: L('po_bank') }

  const signOut = async () => {
    const { logOut } = await import('@/lib/auth')
    await logOut()
    router.push('/dashboard')
  }

  const row = (label: string, value: string) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', padding: '10px 0', borderTop: '1px solid var(--pf-border)' }}>
      <span style={eyebrow}>{label}</span>
      <span style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '13.5px', textAlign: 'right' }}>{value || '—'}</span>
    </div>
  )

  return (
    <div className="pf-in">
      {section ? (
        <button onClick={() => setSection(null)}
          style={{ background: 'transparent', border: 'none', padding: 0, marginBottom: '18px', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', letterSpacing: '0.04em', cursor: 'pointer' }}>
          {L('back_settings')}
        </button>
      ) : (
        <ScreenHeader label={L('set_label')} title={L('set_title')} />
      )}

      {/* The menu — grouped rows, each with its live value as the hint. */}
      {!section && (() => {
        const rows: { group: string; items: { k: string; label: string; hint: string }[] }[] = [
          { group: L('g_account'), items: [
            { k: 'account', label: L('sec_account'), hint: provider?.fullName || email },
            { k: 'password', label: L('pw_title'), hint: '••••••' },
            { k: 'agreement', label: L('sec_agreement'), hint: provider?.signoff?.signedAt ? `${L('ag_signed')} ${formatDate(provider.signoff.signedAt)}` : L('ag_not_signed') },
          ]},
          { group: L('g_company'), items: [
            { k: 'company', label: L('sec_company'), hint: company?.name || '' },
            { k: 'photos', label: L('co_photos'), hint: `${(company?.gallery?.length || 0) + (company?.heroPhoto ? 1 : 0) + (company?.logo ? 1 : 0)} photo(s)` },
            { k: 'contact', label: L('sec_contact'), hint: company?.phone || L('incomplete') },
            { k: 'team', label: L('sec_team'), hint: L('sec_team_hint') },
          ]},
          { group: L('g_pay'), items: [
            { k: 'payout', label: L('sec_payout'), hint: poLoaded ? `${poLoaded.method === 'wave' ? 'Wave' : poLoaded.method === 'orange_money' ? 'Orange Money' : L('po_bank')}` : L('incomplete') },
          ]},
          { group: L('g_prefs'), items: [
            { k: 'notifications', label: L('np_title'), hint: '' },
            { k: 'prefs', label: L('prefs_row'), hint: locale.toUpperCase() },
          ]},
          { group: L('g_help'), items: [
            { k: 'tour', label: L('tour_replay'), hint: L('tour_replay_hint') },
            { k: 'support', label: L('sec_support'), hint: '' },
          ]},
        ]
        return rows.map(g => (
          <div key={g.group} style={{ marginBottom: '18px' }}>
            <div style={{ ...eyebrow, color: 'var(--pf-eyebrow)', margin: '0 0 8px' }}>{g.group}</div>
            <div style={{ borderRadius: '16px', background: 'var(--pf-card)', border: '1px solid var(--pf-border)', overflow: 'hidden' }}>
              {g.items.map((it, i) => (
                <button key={it.k} onClick={() => it.k === 'agreement' ? router.push('/partner/agreement') : it.k === 'tour' ? startTour() : setSection(it.k)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', width: '100%', textAlign: 'left', padding: '14px 16px', background: 'transparent', border: 'none', borderTop: i === 0 ? 'none' : '1px solid var(--pf-border)', cursor: 'pointer' }}>
                  <span style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px' }}>{it.label}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    {it.hint && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: it.hint === L('incomplete') ? 'var(--pf-gold)' : 'var(--pf-faint)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '11rem' }}>{it.hint}</span>}
                    <span style={{ color: 'var(--pf-gold)' }}>›</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))
      })()}

      {section === 'account' && (<>
      {/* Account */}
      <div className="pf-glass" style={cardShape}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ width: '46px', height: '46px', borderRadius: '13px', background: 'var(--pf-green-soft)', color: 'var(--pf-gold)', display: 'grid', placeItems: 'center', fontFamily: 'var(--font-display)', fontSize: '19px', flexShrink: 0, overflow: 'hidden' }}>
            {logo ? <img loading="lazy" decoding="async" src={logo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (provider?.fullName || email || '?').charAt(0).toUpperCase()}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '15px' }}>{provider?.fullName || (locale === 'fr' ? 'Votre nom' : 'Your name')}</div>
            <div style={{ ...eyebrow, marginTop: '4px', textTransform: 'none', letterSpacing: '0.03em' }}>{provider?.primaryPhone || '—'} · {email}</div>
          </div>
          {verified != null && <Chip tone={verified ? 'green' : 'gold'}>{verified ? L('email_verified') : L('email_unverified')}</Chip>}
        </div>
        {/* Email verification for accounts that pre-date the gate: they can
            verify from here instead of being locked out (or never asked). */}
        {verified === false && (
          <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--pf-border)', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <MailWarning size={16} strokeWidth={1.75} style={{ color: 'var(--pf-gold)', flexShrink: 0 }} />
            <p style={{ ...bodyText, fontSize: '0.8125rem', margin: 0, flex: 1, minWidth: '12rem' }}>{L('verify_intro')}</p>
            <GhostButton onClick={async () => { try { await resendVerification(); setVerifyMsg(L('verify_sent')) } catch { setVerifyMsg('…') } }}>{L('verify_send')}</GhostButton>
            <GhostButton onClick={async () => { const ok = await refreshVerified(); setVerified(ok); setVerifyMsg(ok ? '' : L('verify_notyet')) }}>{L('verify_check')}</GhostButton>
            {verifyMsg && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)', width: '100%' }}>{verifyMsg}</span>}
          </div>
        )}
        {verified === true && (
          <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px', fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-success)' }}><MailCheck size={14} strokeWidth={1.75} /> {L('verify_done')}</div>
        )}
        <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--pf-border)' }}>
          <div style={{ ...eyebrow, marginBottom: '4px' }}>{L('your_logo')}</div>
          <p style={{ ...bodyText, fontSize: '0.75rem', margin: '0 0 10px' }}>{L('logo_hint')}</p>
          <div style={{ maxWidth: '18rem' }}>
            <PhotoUpload uid={uid} label={L('your_logo')} fieldName="provider_logo" existingUrl={logo}
              hint={locale === 'fr' ? 'Carré, PNG transparent de préférence' : 'Square, transparent PNG preferred'}
              onUploaded={async (url) => { setLogo(url); await updateProvider(uid, { logo: url }) }} />
          </div>
        </div>
      </div>
      </>)}

      {section === 'password' && (<>
      {/* Password */}
      <SectionTitle action={pwMsg?.ok ? <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-success)' }}>{pwMsg.text}</span> : undefined}>
        {L('pw_title')}
      </SectionTitle>
      <div className="pf-glass" style={cardShape}>
        {!pwOpen ? (
          <GhostButton onClick={() => { setPwOpen(true); setPwMsg(null) }}>{L('pw_change')}</GhostButton>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '10px', marginBottom: '12px' }}>
              <div>
                <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('pw_current')}</div>
                <input style={inputStyle} type="password" autoComplete="current-password" value={pw.current} onChange={e => setPw(p => ({ ...p, current: e.target.value }))} />
              </div>
              <div>
                <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('pw_new')}</div>
                <input style={inputStyle} type="password" autoComplete="new-password" value={pw.next} onChange={e => setPw(p => ({ ...p, next: e.target.value }))} />
              </div>
              <div>
                <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('pw_confirm')}</div>
                <input style={inputStyle} type="password" autoComplete="new-password" value={pw.confirm} onChange={e => setPw(p => ({ ...p, confirm: e.target.value }))} />
              </div>
            </div>
            {pwMsg && !pwMsg.ok && (
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-alert)', margin: '0 0 10px' }}>{pwMsg.text}</p>
            )}
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={savePassword} disabled={pwBusy || !pw.current || !pw.next || !pw.confirm}
                style={{ padding: '9px 18px', background: pw.current && pw.next && pw.confirm ? 'var(--pf-gold-deep)' : 'var(--pf-card)', border: 'none', borderRadius: '10px', color: pw.current && pw.next && pw.confirm ? '#ebe8db' : 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', cursor: pwBusy ? 'wait' : 'pointer', opacity: pwBusy ? 0.6 : 1 }}>
                {L('po_save')}
              </button>
              <GhostButton onClick={() => { setPwOpen(false); setPw({ current: '', next: '', confirm: '' }); setPwMsg(null) }}>{L('cancel')}</GhostButton>
            </div>
          </>
        )}
      </div>
      </>)}

      {section === 'team' && (<>
      <div className="pf-glass" style={cardShape}>
        <div style={{ ...eyebrow, marginBottom: '6px' }}>{L('team_title')}</div>
        <p style={{ ...bodyText, fontSize: '0.8125rem', margin: '0 0 14px' }}>{L('team_intro')}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))', gap: '10px', marginBottom: '10px' }}>
          <input style={inputStyle} placeholder={L('team_name_ph')} value={inv.name} onChange={e => setInv(v => ({ ...v, name: e.target.value }))} />
          <input style={inputStyle} type="email" placeholder={L('team_email_ph')} value={inv.email} onChange={e => setInv(v => ({ ...v, email: e.target.value }))} />
        </div>
        <PrimaryButton disabled={invBusy || !inv.email.trim() || !inv.name.trim()} onClick={async () => {
          if (!company?.id || !uid) return
          setInvBusy(true)
          try { await inviteStaff({ companyId: company.id, providerId: uid, email: inv.email, name: inv.name.trim(), role: 'door' }); setInv({ name: '', email: '' }); await loadStaff() } catch (e) { console.error('invite failed:', e) }
          setInvBusy(false)
        }}>{invBusy ? '…' : L('team_invite')}</PrimaryButton>
        <p style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)', margin: '10px 0 0', lineHeight: 1.5 }}>{L('team_role_door_note').replace('{url}', 'palmeraexp.com/door')}</p>

        <div style={{ marginTop: '16px', borderTop: '1px solid var(--pf-border)', paddingTop: '4px' }}>
          {staff === null ? <p style={{ ...bodyText, fontSize: '12px' }}>…</p> :
           staff.length === 0 ? <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)', margin: '10px 0 0' }}>{L('team_empty')}</p> :
           staff.map(m => (
            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '11px 0', borderBottom: '1px solid var(--pf-border)', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <span style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px' }}>{m.name}</span>
                <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-faint)', marginLeft: '8px' }}>{m.email}</span>
              </div>
              <Chip tone="gold">{L('team_role_door')}</Chip>
              <Chip tone={m.status === 'revoked' ? 'alert' : m.uid ? 'green' : 'neutral'}>{m.status === 'revoked' ? L('team_revoked') : m.uid ? L('team_active') : L('team_invited')}</Chip>
              {m.status === 'active' && <GhostButton tone="alert" onClick={async () => { await revokeStaff(m); loadStaff() }}>{L('team_revoke')}</GhostButton>}
            </div>
          ))}
        </div>
      </div>
      </>)}

      {section === 'company' && (<>
      {/* Company — view, or full onboarding-profile edit (Jordan's catch). */}
      <SectionTitle action={coSaved ? <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-success)' }}>{L('po_saved')}</span> : undefined}>
        {L('sec_company')}
      </SectionTitle>
      {!coEditing ? (
        <div className="pf-glass" style={cardShape}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.0625rem', letterSpacing: '0.03em' }}>{company?.name}</div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <GhostButton onClick={() => setCoEditing(true)}>{L('edit')}</GhostButton>
              {companies.length > 1 && (
                <GhostButton onClick={() => setCompanyId(companies.find(c => c.id !== company?.id)?.id || company!.id!)}>{L('switch_company')}</GhostButton>
              )}
            </div>
          </div>
          <div style={{ marginTop: '10px' }}>
            {row(L('co_city'), cities.find(c => c.id === company?.city)?.name || company?.city || '')}
            {row(L('co_category'), cats.find(c => c.id === company?.category)?.name || company?.category || '')}
            {row(L('co_app_cats'), (company?.categories || []).map(id => MAIN_CATEGORIES.find(m => m.id === id)?.[locale === 'fr' ? 'fr' : 'en'] || id).join(' · ') || '—')}
            {row(L('co_address'), company?.address || '')}
            {row(L('activated'), company?.activatedAt ? formatDate(company.activatedAt) : '—')}
            {row(L('comm_title'), rate != null ? `${+(rate * 100).toFixed(2)}% ${L('comm_per_booking')}` : '—')}
          </div>
        </div>
      ) : (
        <div className="pf-glass" style={cardShape}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '10px', marginBottom: '10px' }}>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_name')} *</div>
              <input style={inputStyle} value={coForm.name} onChange={e => setCoForm(f => ({ ...f, name: e.target.value }))} />
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)', margin: '5px 0 0', lineHeight: 1.45 }}>{L('co_name_hint')}</p>
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_legal')}</div>
              <input style={inputStyle} value={coForm.legalName} onChange={e => setCoForm(f => ({ ...f, legalName: e.target.value }))} />
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)', margin: '5px 0 0', lineHeight: 1.45 }}>{L('co_legal_hint')}</p>
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_category')}</div>
              <select style={{ ...inputStyle, appearance: 'none' }} value={coForm.category} onChange={e => setCoForm(f => ({ ...f, category: e.target.value }))}>
                <option value="">{L('select')}</option>
                {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {/* App taxonomy (1.55): everything the business offers, across
                the app's six mains. Dashboard-only — the app files each
                LISTING by its own pair; the editor outlines these first. */}
            <div style={{ gridColumn: '1 / -1' }}>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_app_cats')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {MAIN_CATEGORIES.map(m => {
                  const on = coForm.categories.includes(m.id)
                  return (
                    <button key={m.id} type="button" aria-pressed={on}
                      onClick={() => setCoForm(f => ({ ...f, categories: on ? f.categories.filter(c => c !== m.id) : [...f.categories, m.id] }))}
                      style={{ padding: '6px 12px', borderRadius: '999px', border: `1px solid ${on ? 'var(--pf-gold)' : 'var(--pf-border-strong)'}`, background: on ? 'var(--pf-gold-soft)' : 'var(--pf-sheet)', color: on ? 'var(--pf-gold)' : 'var(--pf-muted)', fontFamily: 'var(--font-sans)', fontSize: '12px', cursor: 'pointer' }}>
                      {on ? '✓ ' : ''}{m[locale === 'fr' ? 'fr' : 'en']}
                    </button>
                  )
                })}
              </div>
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-faint)', margin: '5px 0 0', lineHeight: 1.45 }}>{L('co_app_cats_hint')}</p>
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_city')}</div>
              <select style={{ ...inputStyle, appearance: 'none' }} value={coForm.city} onChange={e => setCoForm(f => ({ ...f, city: e.target.value }))}>
                <option value="">{L('select')}</option>
                {cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_address')}</div>
              <input style={inputStyle} value={coForm.address} onChange={e => setCoForm(f => ({ ...f, address: e.target.value }))} />
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_maps')}</div>
              <input style={inputStyle} type="url" value={coForm.mapsLink} onChange={e => setCoForm(f => ({ ...f, mapsLink: e.target.value }))} />
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_web')}</div>
              <input style={inputStyle} value={coForm.websiteOrSocial} onChange={e => setCoForm(f => ({ ...f, websiteOrSocial: e.target.value }))} />
            </div>
            {/* Jordan/ChatGPT #28: fuller public profile */}
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_phone')}</div>
              <input style={inputStyle} type="tel" value={coForm.phone} onChange={e => setCoForm(f => ({ ...f, phone: e.target.value }))} />
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_whatsapp')}</div>
              <input style={inputStyle} type="tel" value={coForm.whatsapp} onChange={e => setCoForm(f => ({ ...f, whatsapp: e.target.value }))} />
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_email')}</div>
              <input style={inputStyle} type="email" value={coForm.email} onChange={e => setCoForm(f => ({ ...f, email: e.target.value }))} />
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>Instagram</div>
              <input style={inputStyle} placeholder="@…" value={coForm.instagram} onChange={e => setCoForm(f => ({ ...f, instagram: e.target.value }))} />
            </div>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>TikTok</div>
              <input style={inputStyle} placeholder="@…" value={coForm.tiktok} onChange={e => setCoForm(f => ({ ...f, tiktok: e.target.value }))} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('co_description')}</div>
              <textarea style={{ ...inputStyle, height: '84px', resize: 'vertical' }} maxLength={400} placeholder={L('co_description_ph')} value={coForm.description} onChange={e => setCoForm(f => ({ ...f, description: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={saveCompany} disabled={coSaving || !coForm.name.trim()}
              style={{ padding: '9px 18px', background: coForm.name.trim() ? 'var(--pf-gold-deep)' : 'var(--pf-card)', border: 'none', borderRadius: '10px', color: coForm.name.trim() ? '#ebe8db' : 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', cursor: coForm.name.trim() && !coSaving ? 'pointer' : 'not-allowed', opacity: coSaving ? 0.6 : 1 }}>
              {coSaving ? '…' : L('po_save')}
            </button>
            <GhostButton onClick={() => setCoEditing(false)}>{L('cancel')}</GhostButton>
          </div>
        </div>
      )}
      </>)}

      {section === 'photos' && (<>
      {/* Company photos — hero, logo, gallery; auto-persist on upload. */}
      <SectionTitle>{L('co_photos')}</SectionTitle>
      <div className="pf-glass" style={cardShape}>
        <p style={{ ...bodyText, fontSize: '0.75rem', margin: '0 0 12px' }}>{L('co_photos_hint')}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))', gap: '12px', marginBottom: '14px' }}>
          <div>
            <div style={{ ...eyebrow, marginBottom: '6px' }}>{L('co_hero')}</div>
            <PhotoUpload uid={uid} label={L('co_hero')} fieldName={`company_${company?.id}_hero`} existingUrl={company?.heroPhoto || ''}
              onUploaded={(url) => persistCoPhotos({ heroPhoto: url })} />
          </div>
          <div>
            <div style={{ ...eyebrow, marginBottom: '6px' }}>{L('co_logo')}</div>
            <PhotoUpload uid={uid} label={L('co_logo')} fieldName={`company_${company?.id}_logo`} existingUrl={company?.logo || ''}
              hint={locale === 'fr' ? 'Carré, PNG transparent de préférence' : 'Square, transparent PNG preferred'}
              onUploaded={(url) => persistCoPhotos({ logo: url })} />
          </div>
        </div>
        <div style={{ ...eyebrow, marginBottom: '6px' }}>{L('co_gallery')}</div>
        <GalleryUpload uid={uid} value={company?.gallery || []} onChange={(urls) => persistCoPhotos({ gallery: urls })} />
      </div>
      </>)}

      {section === 'payout' && (<>
      {/* Payout details — owner-entered, per company. */}
      <SectionTitle>{L('sec_payout')}</SectionTitle>
      {!poEditing && poLoaded ? (
        <div className="pf-glass" style={{ ...cardShape, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
            <span style={{ width: '34px', height: '34px', borderRadius: '50%', border: '1px solid var(--pf-border-strong)', display: 'grid', placeItems: 'center', color: 'var(--pf-gold)', fontSize: '13px' }}>◆</span>
            <div>
              <div style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px' }}>
                {methodLabel[poLoaded.method]} — {poLoaded.accountName}
              </div>
              <div style={{ ...eyebrow, marginTop: '3px', textTransform: 'none' }}>
                {poLoaded.method === 'bank_transfer' ? `${poLoaded.bankName} · ${mask(poLoaded.accountRef || '')}` : mask(poLoaded.phone || '')}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {poSaved && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-success)' }}>{L('po_saved')}</span>}
            <GhostButton onClick={() => setPoEditing(true)}>{L('edit')}</GhostButton>
          </div>
        </div>
      ) : !poEditing ? (
        <div className="pf-glass" style={{ ...cardShape, borderStyle: 'dashed' }}>
          <div style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '14px' }}>{L('payout_none_t')}</div>
          <p style={{ ...bodyText, fontSize: '0.8125rem', margin: '6px 0 12px' }}>{L('payout_none_b')}</p>
          <GhostButton onClick={() => setPoEditing(true)}>+ {L('po_add')}</GhostButton>
        </div>
      ) : (
        <div className="pf-glass" style={cardShape}>
          <div style={{ ...eyebrow, marginBottom: '8px' }}>{L('po_method')}</div>
          <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', marginBottom: '14px' }}>
            {(['wave', 'orange_money', 'bank_transfer'] as PoMethod[]).map(m => (
              <button key={m} onClick={() => setPo(p => ({ ...p, method: m }))}
                style={{ padding: '7px 14px', borderRadius: '999px', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '11.5px', border: `1px solid ${po.method === m ? 'var(--pf-border-strong)' : 'var(--pf-border)'}`, background: po.method === m ? 'var(--pf-card)' : 'transparent', color: po.method === m ? 'var(--pf-gold)' : 'var(--pf-faint)' }}>
                {methodLabel[m]}
              </button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '10px', marginBottom: '14px' }}>
            <div>
              <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('po_name')}</div>
              <input style={inputStyle} value={po.accountName} onChange={e => setPo(p => ({ ...p, accountName: e.target.value }))} />
            </div>
            {isMobileMoney ? (
              <div>
                <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('po_phone')}</div>
                <input style={inputStyle} placeholder="+221 …" value={po.phone} onChange={e => setPo(p => ({ ...p, phone: e.target.value }))} />
              </div>
            ) : (
              <>
                <div>
                  <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('po_bankname')}</div>
                  <input style={inputStyle} value={po.bankName} onChange={e => setPo(p => ({ ...p, bankName: e.target.value }))} />
                </div>
                <div>
                  <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('po_ref')}</div>
                  <input style={inputStyle} value={po.accountRef} onChange={e => setPo(p => ({ ...p, accountRef: e.target.value }))} />
                </div>
              </>
            )}
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={savePo} disabled={!poComplete}
              style={{ padding: '9px 18px', background: poComplete ? 'var(--pf-gold-deep)' : 'var(--pf-card)', border: 'none', borderRadius: '10px', color: poComplete ? '#ebe8db' : 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', cursor: poComplete ? 'pointer' : 'not-allowed' }}>
              {L('po_save')}
            </button>
            <GhostButton onClick={() => setPoEditing(false)}>{locale === 'fr' ? 'Annuler' : 'Cancel'}</GhostButton>
          </div>
        </div>
      )}
      </>)}

      {section === 'contact' && (<>
      {/* Contact & hours */}
      <SectionTitle>{L('sec_contact')}</SectionTitle>
      <div className="pf-glass" style={cardShape}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '10px', marginBottom: '12px' }}>
          <div>
            <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('phone_label')}</div>
            <input style={inputStyle} value={contact.phone} onChange={e => setContact(c => ({ ...c, phone: e.target.value }))} />
          </div>
          <div>
            <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('whatsapp_label')}</div>
            <input style={inputStyle} value={contact.whatsapp} onChange={e => setContact(c => ({ ...c, whatsapp: e.target.value }))} />
          </div>
          <div>
            <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('ops_name')}</div>
            <input style={inputStyle} placeholder={locale === 'fr' ? 'Qui gère les réservations au quotidien' : 'Who handles bookings day-to-day'} value={contact.opsName} onChange={e => setContact(c => ({ ...c, opsName: e.target.value }))} />
          </div>
          <div>
            <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('ops_wa')}</div>
            <input style={inputStyle} value={contact.opsWa} onChange={e => setContact(c => ({ ...c, opsWa: e.target.value }))} />
          </div>
        </div>
        <div style={{ marginBottom: '12px' }}>
          <div style={{ ...eyebrow, marginBottom: '5px' }}>{L('hours_label')}</div>
          <input style={inputStyle} placeholder={L('hours_ph')} value={contact.hours} onChange={e => setContact(c => ({ ...c, hours: e.target.value }))} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button onClick={saveContact}
            style={{ padding: '9px 18px', background: 'var(--pf-gold-deep)', border: 'none', borderRadius: '10px', color: '#ebe8db', fontFamily: 'var(--font-sans)', fontSize: '12.5px', cursor: 'pointer' }}>
            {L('po_save')}
          </button>
          {contactSaved && <span style={{ fontFamily: 'var(--font-sans)', fontSize: '11px', color: 'var(--pf-success)' }}>{L('po_saved')}</span>}
        </div>
      </div>
      </>)}

      {section === 'notifications' && (<>
      {/* A map of what is sent, where it goes, and its switch. Stored on the
          provider; the WhatsApp number is the business's (Contact section). */}
      <SectionTitle>{L('np_title')}</SectionTitle>
      <div className="pf-glass" style={listShape}>
        <SettingRow first icon={<Languages size={16} strokeWidth={1.75} />} label={L('np_lang')} control={
          <Segmented label={L('np_lang')} value={prefs.lang ?? 'fr'} onChange={(lang) => setPref({ lang })}
            options={[{ id: 'fr', label: 'Français' }, { id: 'en', label: 'English' }]} />
        } />
      </div>

      <SectionTitle>{L('np_bookings')}</SectionTitle>
      <div className="pf-glass" style={listShape}>
        <SettingRow first icon={<Mail size={16} strokeWidth={1.75} />} label={L('np_email')} value={provider?.email || email}
          control={<Switch label={`${L('np_bookings')} · ${L('np_email')}`} on={prefs.bookings ?? true} onChange={(bookings) => setPref({ bookings })} />} />
        <SettingRow icon={<MessageCircle size={16} strokeWidth={1.75} />} label="WhatsApp"
          value={waNumber ? <button type="button" onClick={() => setSection('contact')} style={linkValue}>{prettyPhone(waNumber)}</button> : undefined}
          control={waNumber
            ? <Switch label={`${L('np_bookings')} · WhatsApp`} on={prefs.whatsapp ?? true} onChange={(whatsapp) => setPref({ whatsapp })} />
            : <GhostButton tone="gold" onClick={() => setSection('contact')}>{L('np_add_number')}</GhostButton>} />
      </div>

      <SectionTitle>{L('np_other')}</SectionTitle>
      <div className="pf-glass" style={listShape}>
        <SettingRow first icon={<Wallet size={16} strokeWidth={1.75} />} label={L('np_payouts')}
          control={<Switch label={L('np_payouts')} on={prefs.payouts ?? true} onChange={(payouts) => setPref({ payouts })} />} />
        <SettingRow icon={<Sparkles size={16} strokeWidth={1.75} />} label={L('np_marketing')}
          control={<Switch label={L('np_marketing')} on={prefs.marketing ?? true} onChange={(marketing) => setPref({ marketing })} />} />
        <SettingRow icon={<MessageCircle size={16} strokeWidth={1.75} />} label={locale === 'fr' ? 'Messages à vos clients' : 'Message your guests'}
          control={<Link href="/partner/push" style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-gold)', textDecoration: 'none' }}>{locale === 'fr' ? 'Ouvrir' : 'Open'} →</Link>} />
      </div>
      </>)}

      {section === 'prefs' && (<>
      {/* Preferences */}
      <SectionTitle>{L('sec_prefs')}</SectionTitle>
      <div className="pf-glass" style={cardShape}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', padding: '4px 0' }}>
          <span style={eyebrow}>{L('lang_label')}</span>
          <div style={{ display: 'flex', border: '1px solid var(--pf-border)', borderRadius: '8px', overflow: 'hidden' }}>
            {(['fr', 'en'] as const).map(l => (
              <button key={l} onClick={() => setLocale(l)} style={{ padding: '6px 12px', background: locale === l ? 'var(--pf-card)' : 'transparent', border: 'none', color: locale === l ? 'var(--pf-gold)' : 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '11px', cursor: 'pointer' }}>{l.toUpperCase()}</button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', padding: '10px 0 4px', borderTop: '1px solid var(--pf-border)' }}>
          <span style={eyebrow}>{L('theme_label')}</span>
          <GhostButton onClick={toggle}>{theme === 'dark' ? L('theme_dark') : L('theme_light')}</GhostButton>
        </div>
      </div>
      </>)}

      {section === 'support' && (<>
      {/* Support */}
      <SectionTitle>{L('sec_support')}</SectionTitle>
      <div className="pf-glass" style={cardShape}>
        <p style={{ ...bodyText, fontSize: '0.875rem', margin: 0 }}>{L('support_body')}</p>
        <div style={{ marginTop: '12px' }}>
          <a href={`mailto:${SUPPORT_EMAIL}`} style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-gold)' }}>{L('contact')} →</a>
        </div>
      </div>
      </>)}

      {!section && (
        <div style={{ marginTop: '8px' }}>
          <GhostButton tone="alert" onClick={signOut}>{L('signout')}</GhostButton>
        </div>
      )}
    </div>
  )
}
