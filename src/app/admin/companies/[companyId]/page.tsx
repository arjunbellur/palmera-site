'use client'
import SisterBusinesses from '@/components/admin/SisterBusinesses'
import ExperienceRates from '@/components/admin/ExperienceRates'
import { confirmGoLive } from '@/lib/publish-warning'
import { inApp, publishFields } from '@/lib/listing-window'
import BusinessAi from '@/components/partner/BusinessAi'
import Link from 'next/link'
// Company detail — the admin's working view of one company: profile,
// experiences (publish/unpublish + curation), agreement sign-off, and the
// account-level controls. pf design language; behavior identical to the old
// /dashboard/admin page it replaces.
import { useEffect, useState, use } from 'react'
import { useRouter } from 'next/navigation'
import {
  getCompany, getProvider, getCompanyAdmin, getExperiencesByCompanyIdAdmin,
  activateCompany, updateCompanyAdminFields, updateCompany, setExperienceStatus, setExperienceTag,
  deleteCompanyCascade, deleteProviderAccountCascade, getCountersignature, setCountersignature, getCountersignatory, setCountersignatory,
  getProviderAdmin, setProviderStatus, getPayoutProfile,
  getOptions, getExperience, saveExperienceWithOptions, updateExperience, updatedAtMs, syncListingWhatsapp, setExperienceComingSoon,
  type Countersignature, type Countersignatory,
} from '@/lib/firestore'
import dynamic from 'next/dynamic'
const ExperienceModal = dynamic(() => import('@/components/dashboard/ExperienceModal'), { ssr: false })
import ConfirmDialog from '@/components/dashboard/ConfirmDialog'
const AgreementDocument = dynamic(() => import('@/components/dashboard/AgreementDocument'), { ssr: false })
import CompanyForm, { type CompanyFormValues } from '@/components/dashboard/CompanyForm'
import { getAgreement, formatAgreementDate, PALMERA_SIGNATORY, AGREEMENT_VERSION } from '@/lib/partner-agreement'
import ContractPanel from '@/components/admin/ContractPanel'
import AmendmentsPanel from '@/components/admin/AmendmentsPanel'
import { isStoredVersion } from '@/lib/contract-shape'
import type { ContractState } from '@/lib/partner-contract'
import { ScreenHeader, Chip, EmptyState, Skeleton, PrimaryButton, GhostButton, card, bodyText, Switch } from '@/components/partner/ui'
import { Field, Grid, SectionHeading, DangerButton, inputStyle, formatDate } from '../../ui'
import { useAdmin } from '../../AdminContext'
import TableNight from '@/components/partner/TableNight'
import { PersonEditor, PayoutEditor } from '@/components/admin/PartnerSetup'
import PartnerFormPanel from '@/components/admin/PartnerFormPanel'
import BillsPanel from '@/components/admin/BillsPanel'
import CompanyLocations from '@/components/admin/CompanyLocations'
import CompanyPhotos from '@/components/admin/CompanyPhotos'
import CompanyTeam from '@/components/admin/CompanyTeam'
import StaffContacts from '@/components/partner/StaffContacts'
import BusinessNumbers from '@/components/partner/BusinessNumbers'
import ActivityLog from '@/components/partner/ActivityLog'
import NewCustomers from '@/components/partner/NewCustomers'
import CompanyReservations from '@/components/admin/CompanyReservations'
import PushPanel from '@/components/admin/PushPanel'
import ClientsPanel from '@/components/partner/ClientsPanel'
import CodesPanel from '@/components/partner/CodesPanel'
import { adminApi } from '@/lib/admin-client'
import { DEFAULT_COMMISSION_RATE } from '@/lib/money'
import { notifyDashboard } from '@/lib/notify-client'
import type { Company, Provider, CompanyPrivateAdmin, CompanyPayoutProfile, Experience, Option, OptionGroup } from '@/lib/schema'

type Tab = 'overview' | 'reservations' | 'photos' | 'team' | 'activity' | 'push' | 'clients' | 'experiences' | 'bills' | 'form' | 'signoff' | 'admin'

/** 0.118 → "11.8" (no rounding, no trailing zeros). Jordan sets rates like
 *  11.8% — Math.round was showing them as 12%. */
const pctText = (rate: number) => String(+(rate * 100).toFixed(2))

const noteStyle: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)', margin: '0 0 16px', lineHeight: 1.6 }

function DetailSkeleton() {
  return (
    <div className="pf-in">
      <Skeleton height="20px" style={{ width: '9rem', marginBottom: '22px' }} />
      <Skeleton height="86px" style={{ maxWidth: '30rem', marginBottom: '22px' }} />
      <Skeleton height="38px" style={{ marginBottom: '22px' }} />
      <div style={{ display: 'grid', gap: '12px' }}>
        <Skeleton height="120px" /><Skeleton height="120px" />
      </div>
    </div>
  )
}

export default function AdminCompanyDetailPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = use(params)
  const router = useRouter()
  const { email: adminEmail, uid: adminUid } = useAdmin()
  const [company, setCompany] = useState<Company | null>(null)
  const [provider, setProvider] = useState<Provider | null>(null)
  const [companyAdmin, setCompanyAdmin] = useState<CompanyPrivateAdmin | null>(null)
  const [experiences, setExperiences] = useState<Experience[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('overview')
  // ?tab=photos (or team, …) opens that tab straight away.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    if (t && ['overview', 'reservations', 'photos', 'team', 'push', 'clients', 'experiences', 'bills', 'form', 'signoff', 'admin'].includes(t)) setTab(t as Tab)
  }, [])

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [listingToDelete, setListingToDelete] = useState<Experience | null>(null)
  const [deletingListing, setDeletingListing] = useState(false)
  const [listingDeleteError, setListingDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false)
  const [deletingAccount, setDeletingAccount] = useState(false)
  const [payoutProfile, setPayoutProfile] = useState<CompanyPayoutProfile | null>(null)

  const [rateInput, setRateInput] = useState(pctText(DEFAULT_COMMISSION_RATE))
  const [savingRate, setSavingRate] = useState(false)

  const [savingProfile, setSavingProfile] = useState(false)
  const [savedProfile, setSavedProfile] = useState(false)

  // Account status: is this partner's dashboard account usable at all. Default
  // 'active' when no admin doc exists yet (every fresh signup). Distinct from
  // company.active, which only reflects the commission-window activation below.
  const [accountStatus, setAccountStatus] = useState<'active' | 'suspended'>('active')
  const [savingStatus, setSavingStatus] = useState(false)

  const [countersign, setCountersign] = useState<Countersignature | null>(null)
  // This partner's own copy of the agreement (Sign-off tab), once loaded.
  const [contract, setContract] = useState<ContractState | null>(null)
  const [signatory, setSignatory] = useState<Countersignatory | null>(null)
  const [repName, setRepName] = useState('')
  const [repTitle, setRepTitle] = useState('')
  const [savingRep, setSavingRep] = useState(false)
  const [editingRep, setEditingRep] = useState(false)
  const [confirmCountersign, setConfirmCountersign] = useState(false)
  const [countersigning, setCountersigning] = useState(false)
  const [countersignError, setCountersignError] = useState('')

  const load = async () => {
    const c = await getCompany(companyId)
    if (!c) { router.replace('/admin'); return }
    const [p, ca, exps, cs, sig, pa, pp] = await Promise.all([
      getProvider(c.providerId), getCompanyAdmin(companyId), getExperiencesByCompanyIdAdmin(companyId),
      getCountersignature(c.providerId), getCountersignatory(), getProviderAdmin(c.providerId),
      getPayoutProfile(companyId),
    ])
    setCompany(c); setProvider(p); setCompanyAdmin(ca); setExperiences(exps)
    setPayoutProfile(pp)
    setCountersign(cs); setSignatory(sig)
    setAccountStatus(pa?.status || 'active')
    // Pre-activation docs may carry an old 10% placeholder; the form shows the
    // real rate only once the company is activated, else today's default.
    if (ca?.commissionRate != null && c.activatedAt) setRateInput(pctText(ca.commissionRate))
    if (sig) { setRepName(sig.name); setRepTitle(sig.title) }
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId])

  // Admin fills in company profile fields directly — for partners (like the
  // several migrated ones with no name at all) who never finished this step.
  const handleSaveProfile = async (values: CompanyFormValues) => {
    setSavingProfile(true)
    await updateCompany(companyId, values)
    // Listings carry the business name; keep them in step on a rename.
    const name = values.name.trim()
    if (name && name !== company?.name) {
      await Promise.all(experiences.map((e) => updateExperience(e.id!, { provider: name })))
      setExperiences((prev) => prev.map((e) => ({ ...e, provider: name })))
    }
    // The apps read the booking WhatsApp from each listing, not the company.
    if ((values.whatsapp || '') !== (company?.whatsapp || '')) await syncListingWhatsapp(companyId, experiences, values.whatsapp)
    setCompany((c) => (c ? { ...c, ...values } : c))
    setSavingProfile(false); setSavedProfile(true); setTimeout(() => setSavedProfile(false), 2500)
  }

  const handleToggleAccountStatus = async () => {
    if (!provider) return
    setSavingStatus(true)
    const next = accountStatus === 'active' ? 'suspended' : 'active'
    await setProviderStatus(provider.uid, next)
    setAccountStatus(next)
    setSavingStatus(false)
  }

  // Percent → rate, decimal-safe: 11.8 → 0.118 (not 0.11800000000000001).
  const parseRate = () => {
    const pct = Math.max(0, Math.min(100, parseFloat(rateInput) || 0))
    return Math.round(pct * 100) / 10000
  }
  const handleActivate = async () => {
    setSavingRate(true)
    const rate = parseRate()
    await activateCompany(companyId, rate)
    await load(); setSavingRate(false)
  }
  const handleSaveRate = async () => {
    setSavingRate(true)
    const rate = parseRate()
    await updateCompanyAdminFields(companyId, { commissionRate: rate })
    await load(); setSavingRate(false)
  }
  const [publishError, setPublishError] = useState('')
  // Jordan onboards businesses for them — an admin can author listings on a
  // partner's behalf. Same editor, same single save path as the partner uses.
  const [showExpModal, setShowExpModal] = useState(false)
  const [editingExp, setEditingExp] = useState<Experience | undefined>()
  const [tablesOf, setTablesOf] = useState<Experience | null>(null)
  const [editingOptions, setEditingOptions] = useState<Option[]>([])
  const openNewExp = () => { setEditingExp(undefined); setEditingOptions([]); setShowExpModal(true) }
  const openEditExp = async (e: Experience) => {
    // Always the latest copy: this page's list may be older than what the
    // partner or the AI connector has since saved.
    const [fresh, opts] = await Promise.all([getExperience(e.id!), getOptions(e.id!)])
    setEditingExp(fresh ?? e); setEditingOptions(opts); setShowExpModal(true)
  }
  const handleSaveExp = async (data: Partial<Experience>, groups: (OptionGroup & { options: Option[] })[]) => {
    await saveExperienceWithOptions({ companyName: company?.name || '', existingId: editingExp?.id, data, groups, loadedUpdatedAt: updatedAtMs(editingExp) })
    setShowExpModal(false); setEditingExp(undefined)
    await load()
  }
  // Invariant #7: lat/lng, img, and cancellationPolicy are required at publish.
  const publishBlockers = (e: Experience): string[] => [
    ...(!e.img ? ['hero photo'] : []),
    ...(!e.mapsLink ? ['a Google Maps link'] : []),
    ...(!e.cancellationPolicy?.tier ? ['cancellation policy'] : []),
  ]
  const handleDeleteListing = async () => {
    if (!listingToDelete?.id) return
    setDeletingListing(true); setListingDeleteError('')
    try {
      await adminApi('POST', '/api/admin/partners', { action: 'delete_listing', listingId: listingToDelete.id })
      setExperiences((prev) => prev.filter((x) => x.id !== listingToDelete.id))
      setListingToDelete(null)
    } catch (err) { setListingDeleteError((err as Error).message) }
    setDeletingListing(false)
  }

  const handlePublish = async (id: string, status: Experience['status']) => {
    setPublishError('')
    if (status === 'published') {
      const e = experiences.find((x) => x.id === id)
      const missing = e ? publishBlockers(e) : []
      if (missing.length) { setPublishError(`Can’t publish “${e?.title}” — the provider still needs to add: ${missing.join(', ')}.`); return }
      if (!confirmGoLive(e, 'en')) return
    }
    await setExperienceStatus(id, status)
    setExperiences((prev) => prev.map((e) => (e.id === id ? { ...e, status, active: status === 'published', ...(status === 'published' ? publishFields(e) : {}) } : e)))
  }
  const handleComingSoon = async (e: Experience, on: boolean) => {
    setPublishError('')
    if (on && !e.img) { setPublishError(`“${e.title}” needs a main photo before it can show as coming soon.`); return }
    if (!on && publishBlockers(e).length) { setPublishError(`Can’t open bookings on “${e.title}” yet. It still needs: ${publishBlockers(e).join(', ')}.`); return }
    await setExperienceComingSoon(e.id!, on)
    setExperiences((prev) => prev.map((x) => (x.id === e.id ? { ...x, comingSoon: on, ...(on ? { status: 'published' as const, active: true } : {}) } : x)))
  }
  /** Palmera-only switches on a listing (the partner's editor does not show them). */
  const handleSwitch = async (e: Experience, field: 'hideGoingCount' | 'orderAtEvent' | 'allowRecurring', on: boolean) => {
    setPublishError('')
    setExperiences((prev) => prev.map((x) => (x.id === e.id ? { ...x, [field]: on } : x)))
    try { await updateExperience(e.id!, { [field]: on }) }
    catch { setExperiences((prev) => prev.map((x) => (x.id === e.id ? { ...x, [field]: !on } : x))); setPublishError(`That did not save on “${e.title}”. Try again.`) }
  }
  /** Women only for the whole business: the company and every listing it has. */
  const handleCashout = async (on: boolean) => {
    setPublishError('')
    try {
      await updateCompanyAdminFields(companyId, { commissionAtCashout: on })
      setCompanyAdmin((c) => ({ ...(c as CompanyPrivateAdmin), commissionAtCashout: on }))
    } catch { setPublishError('Commission at cash-out did not save. Try again.') }
  }
  const handleWomenOnly = async (on: boolean) => {
    setPublishError('')
    try {
      await updateCompany(companyId, { womenOnly: on })
      await Promise.all(experiences.filter((e) => e.id).map((e) => updateExperience(e.id!, { womenOnly: on })))
      setCompany((c) => (c ? { ...c, womenOnly: on } : c))
      setExperiences((prev) => prev.map((e) => ({ ...e, womenOnly: on })))
    } catch { setPublishError('Women only did not save. Try again.') }
  }
  const handleTag = async (id: string, tag: string) => {
    await setExperienceTag(id, tag || null)
    setExperiences((prev) => prev.map((e) => (e.id === id ? { ...e, tag: tag || null } : e)))
  }
  // Take the business out of the app without deleting anything: every live
  // listing goes to unpublished, and can be published again one by one.
  const [confirmOffline, setConfirmOffline] = useState(false)
  const [takingOffline, setTakingOffline] = useState(false)
  const liveCount = experiences.filter((e) => e.status === 'published').length
  const handleTakeOffline = async () => {
    setTakingOffline(true); setDeleteError('')
    try {
      const live = experiences.filter((e) => e.status === 'published')
      await Promise.all(live.map((e) => setExperienceStatus(e.id!, 'unpublished')))
      setExperiences((prev) => prev.map((e) => (e.status === 'published' ? { ...e, status: 'unpublished', active: false } : e)))
      setConfirmOffline(false)
    } catch { setDeleteError('Some listings could not be taken offline. Reload and check the Experiences tab.') }
    setTakingOffline(false)
  }
  const handleDuplicate = async () => {
    setDuplicating(true); setDeleteError('')
    // Server-side: the rules only let a partner create a company under their own account.
    try { const r = await adminApi<{ companyId: string }>('POST', '/api/admin/partners', { action: 'duplicate_company', companyId }); router.push(`/admin/companies/${r.companyId}`) }
    catch { setDeleteError('Could not duplicate this company. Please try again.'); setDuplicating(false) }
  }
  const handleDelete = async () => {
    setDeleting(true); setDeleteError('')
    try { await deleteCompanyCascade(companyId); router.replace('/admin') }
    catch { setDeleteError('Could not delete this company. Please try again.'); setDeleting(false) }
  }

  const handleDeleteAccount = async () => {
    if (!company) return
    setDeletingAccount(true); setDeleteError('')
    try { await deleteProviderAccountCascade(company.providerId); router.replace('/admin') }
    catch { setDeleteError('Could not delete this account. Please try again.'); setDeletingAccount(false); setConfirmDeleteAccount(false) }
  }
  const handleSaveRep = async () => {
    if (!repName.trim() || !repTitle.trim()) return
    setSavingRep(true); setCountersignError('')
    try {
      const rec: Countersignatory = { name: repName.trim(), title: repTitle.trim(), updatedByEmail: adminEmail, updatedAt: new Date().toISOString() }
      await setCountersignatory(rec)
      setSignatory(rec); setEditingRep(false); setSavingRep(false)
    } catch { setCountersignError('Could not save the representative.'); setSavingRep(false) }
  }
  const handleCountersign = async () => {
    if (!signatory || !provider) return
    setCountersigning(true); setCountersignError('')
    try {
      const record: Countersignature = {
        status: 'executed', agreementVersion: provider.signoff?.agreementVersion || AGREEMENT_VERSION, signatoryEntity: PALMERA_SIGNATORY.entity,
        signatoryName: signatory.name, signatoryTitle: signatory.title, executedByEmail: adminEmail, executedAt: new Date().toISOString(),
      }
      await setCountersignature(provider.uid, record)
      setCountersign(record); setConfirmCountersign(false); setCountersigning(false)
      // Tell the partner their agreement is executed — best-effort.
      void notifyDashboard({ kind: 'agreement_countersigned', providerId: provider.uid })
    } catch { setCountersignError('Could not countersign.'); setCountersigning(false) }
  }

  if (loading) return <DetailSkeleton />
  if (!company) return null

  const signoff = provider?.signoff
  const executed = countersign?.status === 'executed'
  const configured = !!signatory?.name && !!signatory?.title
  const showRepForm = editingRep || !configured
  const providerDate = signoff ? formatAgreementDate(signoff.signedAt, 'en') : ''

  const TABS: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'reservations', label: 'Reservations' },
    { key: 'photos', label: 'Logo and photos' },
    { key: 'team', label: 'Team' },
    { key: 'activity', label: 'Activity log' },
    { key: 'push', label: 'Followers and messages' },
    { key: 'clients', label: 'Clients and codes' },
    { key: 'experiences', label: `Experiences (${experiences.length})` },
    { key: 'bills', label: 'Bills' },
    { key: 'form', label: 'Partner form' },
    { key: 'signoff', label: 'Sign-off' },
    { key: 'admin', label: 'Admin controls' },
  ]

  return (
    <div className="pf-in">
      <Link href="/admin/directory" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none', color: 'var(--pf-faint)', fontFamily: 'var(--font-sans)', fontSize: '11px', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '22px' }}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M7.5 2L3.5 6L7.5 10" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" /></svg>
        All partners
      </Link>

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', marginBottom: '8px' }}>
        <ScreenHeader label="Company profile" title={company.name || 'Untitled company'} />
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <a href={`/partner?as=${companyId}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: '40px', padding: '0 16px', borderRadius: '999px', border: '1px solid var(--pf-gold)', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '13px', textDecoration: 'none' }}>View as partner</a>
          <a href={`/door?company=${companyId}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: '40px', padding: '0 16px', borderRadius: '999px', border: '1px solid var(--pf-gold)', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '13px', textDecoration: 'none' }}>Door view</a>
          <GhostButton onClick={handleDuplicate} disabled={duplicating}>{duplicating ? 'Duplicating…' : 'Duplicate company'}</GhostButton>
          <DangerButton onClick={() => { setDeleteError(''); setConfirmDelete(true) }}>Delete company</DangerButton>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '24px' }}>
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }}>{provider?.email}</span>
        <Chip tone={accountStatus === 'suspended' ? 'alert' : 'green'}>{accountStatus === 'suspended' ? 'Account suspended' : 'Account active'}</Chip>
        <Chip tone={provider?.onboardingStage === 'complete' ? 'gold' : 'neutral'}>{provider?.onboardingStage === 'complete' ? 'Graduated' : 'In onboarding'}</Chip>
        {companyAdmin?.commissionRate != null && company.activatedAt && <Chip tone="neutral">{pctText(companyAdmin.commissionRate)}% commission</Chip>}
      </div>

      {confirmDelete && (
        <ConfirmDialog locale="en" title="Delete this company?" note="Removes the company and its experiences. The provider account is not affected."
          error={deleteError} confirmLabel="Delete permanently" busyLabel="Deleting…" busy={deleting}
          onConfirm={handleDelete} onCancel={() => setConfirmDelete(false)}>
          You&apos;re about to permanently delete <strong style={{ color: 'var(--db-text)' }}>{company.name}</strong> and {experiences.length} experience(s). This cannot be undone.
        </ConfirmDialog>
      )}
      {listingToDelete && (
        <ConfirmDialog locale="en" title="Delete this listing?" note="Only a listing that is not live and has no bookings can be deleted."
          error={listingDeleteError} confirmLabel="Delete permanently" busyLabel="Deleting…" busy={deletingListing}
          onConfirm={handleDeleteListing} onCancel={() => { setListingToDelete(null); setListingDeleteError('') }}>
          <strong style={{ color: 'var(--db-text)' }}>{listingToDelete.title || 'Untitled'}</strong> and its options will be removed. This cannot be undone.
        </ConfirmDialog>
      )}
      {confirmOffline && (
        <ConfirmDialog locale="en" title="Take every listing offline?" note="Nothing is deleted. Bookings already made are not affected. Publish listings again from the Experiences tab."
          error={deleteError} confirmLabel="Take offline" busyLabel="Working…" busy={takingOffline}
          onConfirm={handleTakeOffline} onCancel={() => setConfirmOffline(false)}>
          Members will stop seeing <strong style={{ color: 'var(--db-text)' }}>{liveCount} live listing(s)</strong> from <strong style={{ color: 'var(--db-text)' }}>{company.name || 'this company'}</strong> in the app straight away.
        </ConfirmDialog>
      )}
      {confirmDeleteAccount && (
        <ConfirmDialog title="Delete this entire partner account?" note="Removes ALL of this provider's companies, listings, payout details, countersignature, and the provider record. Their login is NOT deleted — signing in again starts a fresh, blank account."
          error={deleteError} confirmLabel="Delete entire account" busyLabel="Deleting…" busy={deletingAccount}
          onConfirm={handleDeleteAccount} onCancel={() => setConfirmDeleteAccount(false)}>
          You&apos;re about to erase <strong style={{ color: 'var(--db-text)' }}>{provider?.fullName || provider?.email}</strong> — every company and listing they have. This cannot be undone.
        </ConfirmDialog>
      )}
      {confirmCountersign && signatory && (
        <ConfirmDialog title="Countersign as Palmera?" note={`Executes the agreement on behalf of ${PALMERA_SIGNATORY.entity}, recorded against your account (${adminEmail}).`}
          error={countersignError} confirmLabel="Countersign" busyLabel="Signing…" busy={countersigning}
          onConfirm={handleCountersign} onCancel={() => setConfirmCountersign(false)}>
          You&apos;re countersigning as <strong style={{ color: 'var(--db-text)' }}>{signatory.name}, {signatory.title}</strong> for <strong style={{ color: 'var(--db-text)' }}>{provider?.fullName || provider?.email}</strong>. This marks the agreement fully executed.
        </ConfirmDialog>
      )}

      <div style={{ display: 'flex', overflowX: 'auto', borderBottom: '1px solid var(--pf-border)', marginBottom: '26px', scrollbarWidth: 'none' }}>
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            style={{ flexShrink: 0, padding: '10px 20px', background: 'transparent', border: 'none', borderBottom: tab === t.key ? '2px solid var(--pf-gold)' : '2px solid transparent', color: tab === t.key ? 'var(--pf-gold)' : 'var(--pf-faint)', fontSize: '13px', fontFamily: 'var(--font-sans)', letterSpacing: '0.04em', cursor: 'pointer', marginBottom: '-1px' }}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div>
          <SectionHeading>Company</SectionHeading>
          <CompanyForm initial={company} submitLabel="Save company profile" saving={savingProfile} onSubmit={handleSaveProfile} />
          {savedProfile && <p style={{ fontSize: '13px', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', marginTop: '12px' }}>✓ Saved</p>}
          <SectionHeading>Locations</SectionHeading>
          <CompanyLocations companyId={companyId} initial={company.locations ?? []} onChange={(l) => setCompany((c) => (c ? { ...c, locations: l } : c))} />
          <SectionHeading>Contact person and login</SectionHeading>
          {provider ? (
            <>
              <PersonEditor provider={provider} onSaved={(patch) => setProvider((p) => (p ? { ...p, ...patch } : p))} />
              <div style={{ marginTop: '18px' }}><Grid><Field label="Onboarding stage" value={provider.onboardingStage} /></Grid></div>
            </>
          ) : (
            <p style={noteStyle}>No owner account.</p>
          )}
        </div>
      )}

      {tab === 'reservations' && company.providerId && <><CompanyReservations companyId={companyId} providerId={company.providerId} /><NewCustomers key={companyId} companyId={companyId} /></>}

      {tab === 'photos' && (
        <div>
          <CompanyPhotos companyId={companyId} initial={{ logo: company.logo ?? null, heroPhoto: company.heroPhoto ?? null, gallery: company.gallery ?? [] }} onChange={(m) => setCompany((c) => (c ? { ...c, ...m } : c))} />
        </div>
      )}

      {tab === 'team' && company.providerId && (
        <><CompanyTeam companyId={companyId} providerId={company.providerId} ownerName={provider?.fullName} ownerEmail={provider?.email} /><BusinessNumbers key={`n${companyId}`} companyId={companyId} /><StaffContacts key={companyId} companyId={companyId} />
          <SectionHeading>AI access</SectionHeading>
          <BusinessAi companyId={companyId} locale="en" admin /></>
      )}

      {tab === 'activity' && <ActivityLog key={companyId} companyId={companyId} lang="en" />}

      {tab === 'push' && <PushPanel key={companyId} api="/api/admin/push" companyId={companyId} events={experiences.filter((e) => e.status === 'published' && inApp(e)).map((e) => ({ id: e.id!, title: e.title }))} templates companyName={company?.name || ''} />}

      {tab === 'clients' && <><ClientsPanel key={`l-${companyId}`} companyId={companyId} locale="en" /><CodesPanel key={`c-${companyId}`} companyId={companyId} locale="en" /></>}

      {tab === 'experiences' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '14px' }}>
            <PrimaryButton onClick={openNewExp}>+ Add experience</PrimaryButton>
          </div>
          {publishError && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-alert)', margin: '0 0 16px' }}>{publishError}</p>}
          {experiences.length === 0 ? (
            <EmptyState icon="▦" title="No experiences yet" body="Create one on this partner's behalf — it saves exactly as if they had made it."
              action={<PrimaryButton onClick={openNewExp}>+ Add experience</PrimaryButton>} />
          ) : experiences.map((e) => (
            <div key={e.id} style={{ ...card, marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', flexWrap: 'wrap' }}>
                <p style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '15px', margin: 0 }}>{e.title || 'Untitled'}</p>
                <Chip tone={e.status === 'published' ? 'green' : 'neutral'}>{e.status}</Chip>
                {e.status === 'unpublished' && e.takenDownAt && <Chip tone="gold">Taken down automatically</Chip>}
                {e.shownOn === 'website' && <Chip tone="neutral">Website only</Chip>}
                {e.comingSoon && <Chip tone="gold">Coming soon · booking off</Chip>}
                {(e.needsReview?.length ?? 0) > 0 && (
                  <Chip tone="alert">Needs review: {e.needsReview!.join(', ')}</Chip>
                )}
              </div>
              <Grid>
                <Field label="Category" value={e.category} />
                <Field label="City" value={e.city} />
                <Field label="Price" value={e.price != null ? `${e.price.toLocaleString()} ${e.currency || ''} (${e.priceUnit})` : 'Reservation'} />
                <Field label="Guests" value={e.minGuests != null || e.maxGuests != null ? `${e.minGuests ?? 1}–${e.maxGuests ?? '∞'}` : undefined} />
              </Grid>
              <div style={{ display: 'flex', gap: '22px', flexWrap: 'wrap', marginTop: '14px' }}>
                {([['hideGoingCount', 'Show how many are going', true], ['orderAtEvent', 'Order at the event', false], ['allowRecurring', 'Recurring bookings', false]] as const).filter(([field]) => field !== 'allowRecurring' || e.scheduleType !== 'one_time').map(([field, label, inverted]) => (
                  <label key={field} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>
                    <Switch label={`${label}: ${e.title}`} on={inverted ? !e[field] : !!e[field]} onChange={(next) => handleSwitch(e, field, inverted ? !next : next)} />{label}
                  </label>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px', flexWrap: 'wrap' }}>
                <GhostButton onClick={() => openEditExp(e)}>Edit</GhostButton>
                {e.optionGroups?.some((g) => g.kind === 'tables') && <GhostButton onClick={() => setTablesOf(e)}>Tables</GhostButton>}
                {e.comingSoon
                  ? <GhostButton tone="gold" onClick={() => handleComingSoon(e, false)}>Open bookings</GhostButton>
                  : e.status !== 'published' && <GhostButton onClick={() => handleComingSoon(e, true)}>Show as coming soon</GhostButton>}
                {e.status === 'published' ? (
                  <GhostButton onClick={() => handlePublish(e.id!, 'unpublished')}>Unpublish</GhostButton>
                ) : (() => {
                  const blockers = publishBlockers(e)
                  return blockers.length ? (
                    <>
                      {/* Clicking still routes through handlePublish, which
                          surfaces the full error line — not a dead button. */}
                      <GhostButton onClick={() => handlePublish(e.id!, 'published')}>Publish</GhostButton>
                      {/* Blockers stay VISIBLE, not buried in a hover tooltip. */}
                      {blockers.map((b) => <Chip key={b} tone="alert">needs {b}</Chip>)}
                    </>
                  ) : (
                    <PrimaryButton onClick={() => handlePublish(e.id!, 'published')}>{e.status === 'unpublished' && e.takenDownAt ? 'Republish' : 'Publish'}</PrimaryButton>
                  )
                })()}
                <input defaultValue={e.tag || ''} placeholder="Curation tag" onBlur={(ev) => { if (ev.target.value !== (e.tag || '')) handleTag(e.id!, ev.target.value) }}
                  style={{ ...inputStyle, width: '10rem' }} />
                {e.status !== 'published' && <span style={{ marginLeft: 'auto' }}><DangerButton onClick={() => { setListingDeleteError(''); setListingToDelete(e) }}>Delete</DangerButton></span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'bills' && <BillsPanel companyId={companyId} canSwitch />}
      {tab === 'form' && <PartnerFormPanel companyId={companyId} />}

      {tab === 'signoff' && (
        <div>
          <ContractPanel providerId={company.providerId} onState={setContract} />
          {!signoff?.signedAt ? (
            <EmptyState icon="✎" title="Not signed yet" body="The provider has not signed the partnership agreement." />
          ) : (
            <>
              <SectionHeading>Provider signature</SectionHeading>
              <div style={{ ...card, marginBottom: '22px' }}>
                <p style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic', color: 'var(--pf-text)', fontSize: '18px', margin: '0 0 4px' }}>{signoff.typedSignature || signoff.signedBy}</p>
                <p style={{ fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)', margin: 0 }}>{signoff.signatoryRole ? `${signoff.signatoryRole} · ` : ''}{providerDate}{signoff.agreementVersion ? ` · Version ${signoff.agreementVersion}` : ''}</p>
              </div>

              <SectionHeading>Palmera countersignature</SectionHeading>
              {executed ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', background: 'var(--pf-green-soft)', border: '1px solid var(--pf-border-strong)', borderRadius: '14px', padding: '14px 20px', marginBottom: '22px' }}>
                  <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--pf-success)', flexShrink: 0 }} />
                  <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', margin: 0 }}>{countersign!.signatoryName}{countersign!.signatoryTitle ? `, ${countersign!.signatoryTitle}` : ''} · countersigned {formatDate(countersign!.executedAt)} by {countersign!.executedByEmail}</p>
                </div>
              ) : (
                <div style={{ ...card, marginBottom: '22px' }}>
                  <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)', margin: '0 0 16px', fontStyle: 'italic' }}>Awaiting Palmera countersignature.</p>
                  {showRepForm ? (
                    <div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))', gap: '12px', marginBottom: '14px' }}>
                        <input value={repName} onChange={(e) => setRepName(e.target.value)} placeholder="Full name" style={inputStyle} />
                        <input value={repTitle} onChange={(e) => setRepTitle(e.target.value)} placeholder="Title" style={inputStyle} />
                      </div>
                      {countersignError && <p style={{ fontSize: '12px', color: 'var(--pf-alert)', margin: '0 0 12px' }}>{countersignError}</p>}
                      <PrimaryButton onClick={handleSaveRep}>{savingRep ? 'Saving…' : 'Save representative'}</PrimaryButton>
                    </div>
                  ) : (
                    <div>
                      <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', margin: '0 0 14px' }}>
                        Signing as <strong>{signatory!.name}</strong>, {signatory!.title}
                        <button onClick={() => setEditingRep(true)} style={{ marginLeft: '10px', background: 'transparent', border: 'none', color: 'var(--pf-gold)', fontSize: '12px', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>edit</button>
                      </p>
                      <PrimaryButton onClick={() => { setCountersignError(''); setConfirmCountersign(true) }}>Countersign as Palmera</PrimaryButton>
                    </div>
                  )}
                </div>
              )}

              <AmendmentsPanel key={company.providerId} providerId={company.providerId} />

              <SectionHeading>Agreement as signed</SectionHeading>
              {isStoredVersion(signoff.agreementVersion) && !contract?.signedContent ? (
                // Never show the standard text in place of a contract written for this partner.
                <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)', margin: 0 }}>{contract ? 'The text this partner signed could not be found.' : 'Loading the signed text…'}</p>
              ) : <AgreementDocument content={contract?.signedContent?.en ?? getAgreement('en', signoff.agreementVersion || 'v2.0-2026-09')} locale="en" maxHeight="24rem"
                signatures={{
                  effectiveDate: providerDate, palmeraPending: !executed,
                  palmera: { entity: countersign?.signatoryEntity || PALMERA_SIGNATORY.entity, name: countersign?.signatoryName || '', title: countersign?.signatoryTitle || '', date: executed && countersign?.executedAt ? formatDate(countersign.executedAt) : '' },
                  provider: { businessName: signoff.businessName || company.legalName, name: signoff.typedSignature || signoff.signedBy, title: signoff.signatoryRole, date: providerDate },
                }} />}
            </>
          )}
        </div>
      )}

      {tablesOf && <TableNight expId={tablesOf.id!} title={tablesOf.title} locale="en" onClose={() => setTablesOf(null)} />}
      {showExpModal && company && (
        <ExperienceModal
          commissionRate={companyAdmin?.commissionRate ?? null}
          providerId={company.providerId}
          storageUid={adminUid}
          companyId={companyId}
          companyName={company.name}
          defaultCategory={company.category}
          companyCategories={company.categories}
          defaultCity={company.city}
          experience={editingExp}
          existingOptions={editingOptions}
          onSave={handleSaveExp}
          onClose={() => { setShowExpModal(false); setEditingExp(undefined) }}
        />
      )}

      {tab === 'admin' && (
        <div>
          <SectionHeading>Provider account</SectionHeading>
          <p style={noteStyle}>{accountStatus === 'suspended' ? 'Suspended, across all their companies' : 'Active'}</p>
          {accountStatus === 'suspended' ? (
            <PrimaryButton onClick={handleToggleAccountStatus}>{savingStatus ? 'Saving…' : 'Reactivate account'}</PrimaryButton>
          ) : (
            <DangerButton onClick={handleToggleAccountStatus} disabled={savingStatus}>{savingStatus ? 'Saving…' : 'Suspend account'}</DangerButton>
          )}

          <SectionHeading>Commission activation</SectionHeading>
          <p style={noteStyle}>
            {company.activatedAt ? `Activated ${formatDate(company.activatedAt)} · 12 months` : 'Not activated'}
          </p>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
            <div>
              <p style={{ fontFamily: 'var(--font-sans)', fontSize: '10px', color: 'var(--pf-faint)', letterSpacing: '0.08em', textTransform: 'uppercase', margin: '0 0 6px' }}>Commission rate (%)</p>
              <input type="number" min="0" max="100" step="0.1" inputMode="decimal" value={rateInput}
                onChange={(e) => setRateInput(e.target.value)} style={{ ...inputStyle, width: '6rem' }} />
            </div>
            {company.activatedAt ? (
              <GhostButton onClick={handleSaveRate}>{savingRate ? 'Saving…' : 'Update rate'}</GhostButton>
            ) : (
              <PrimaryButton onClick={handleActivate}>{savingRate ? 'Activating…' : 'Activate company'}</PrimaryButton>
            )}
            {companyAdmin?.commissionRate == null && <Chip tone="alert">No rate set</Chip>}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', margin: '16px 0' }}>
            <Switch label="Commission at cash-out" on={!!companyAdmin?.commissionAtCashout} onChange={handleCashout} />Commission at cash-out
          </label>
          <ExperienceRates companyId={companyId} experiences={experiences} rates={companyAdmin?.experienceRates ?? {}} businessRate={companyAdmin?.commissionRate ?? null} />
          <SectionHeading>Partner payout details</SectionHeading>
          <PayoutEditor companyId={companyId} profile={payoutProfile} onSaved={setPayoutProfile} />

          <SectionHeading>Sister businesses</SectionHeading>
          <SisterBusinesses company={{ ...company, id: companyId }} />

          <SectionHeading>Women only</SectionHeading>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', margin: '0 0 16px' }}>
            <Switch label="Women only business" on={!!company.womenOnly} onChange={handleWomenOnly} />The business and all {experiences.length} of its listings
          </label>
          {publishError && <p style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-alert)', margin: '0 0 16px' }}>{publishError}</p>}

          <SectionHeading>Take offline</SectionHeading>
          <p style={noteStyle}>
            {liveCount > 0
              ? `${liveCount} live in the app`
              : 'Nothing live'}
          </p>
          {liveCount > 0 && <DangerButton onClick={() => { setDeleteError(''); setConfirmOffline(true) }}>Take all listings offline</DangerButton>}

          <SectionHeading>Danger zone</SectionHeading>
          <div style={{ ...card, borderColor: 'color-mix(in srgb, var(--pf-alert) 40%, transparent)' }}>
            <p style={{ ...bodyText, fontSize: '13px', margin: '0 0 16px' }}>
              <strong style={{ color: 'var(--pf-text)' }}>Delete company</strong> removes this business and its listings; the provider keeps their account and any other companies.
              {' '}<strong style={{ color: 'var(--pf-text)' }}>Delete entire account</strong> erases everything this provider has — all companies, listings, payout details, and their signed-agreement countersignature. Their Firebase login itself can&apos;t be removed from here; if they sign in again they start from a blank account.
            </p>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              <DangerButton onClick={() => { setDeleteError(''); setConfirmDelete(true) }}>Delete company</DangerButton>
              <DangerButton solid onClick={() => { setDeleteError(''); setConfirmDeleteAccount(true) }}>Delete entire partner account</DangerButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
