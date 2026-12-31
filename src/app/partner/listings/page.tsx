'use client'
import { confirmGoLive } from '@/lib/publish-warning'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSWRLite } from '@/lib/swr-lite'
import { usePartner } from '../PartnerContext'
import { t } from '../i18n'
import {
  getExperiencesByCompany, getExperience, addExperience, deleteExperience, getOptions, addOption, saveExperienceWithOptions, updatedAtMs, setExperienceStatus, setExperienceComingSoon,
  getCompanyAdmin,
} from '@/lib/firestore'
import ConfirmDialog from '@/components/dashboard/ConfirmDialog'
import type { Experience, ExperienceStatus, Option, OptionGroup } from '@/lib/schema'
import { formatAmount } from '@/lib/money'
import { ScreenHeader, EmptyState, GhostButton, PrimaryButton, Skeleton, card, cardShape, eyebrow, Chip, SearchInput, type Tone } from '@/components/partner/ui'
import dynamic from 'next/dynamic'
const TableNight = dynamic(() => import('@/components/partner/TableNight'), { ssr: false })
const ExperienceModal = dynamic(() => import('@/components/dashboard/ExperienceModal'), { ssr: false })
import { LayoutGrid, Eye, Copy, X } from 'lucide-react'
import ListingPreview from '@/components/dashboard/ListingPreview'
import { useEscape } from '@/lib/use-escape'
import { listingLink, downloadQr } from '@/components/dashboard/OptionExtras'

const STATUS: Record<ExperienceStatus, { key: string; tone: Tone }> = {
  published: { key: 'st_published', tone: 'green' },
  draft: { key: 'st_draft', tone: 'neutral' },
  pending_review: { key: 'st_pending', tone: 'gold' },
  unpublished: { key: 'st_unpublished', tone: 'neutral' },
  archived: { key: 'st_archived', tone: 'neutral' },
}

export default function ListingsScreen() {
  const router = useRouter()
  const { uid, company, locale } = usePartner()
  const L = (k: string) => t(locale, k)
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<Experience | undefined>()
  const [editingOptions, setEditingOptions] = useState<Option[]>([])

  // Cached across visits: the grid paints at once on the way back from
  // another tab, then refreshes; every save below calls reload().
  const companyId = company?.id
  const { data, loaded, reload: load } = useSWRLite(
    uid && companyId ? `listings:${companyId}` : null,
    async () => {
      const [exps, adm] = await Promise.all([getExperiencesByCompany(uid, companyId!), getCompanyAdmin(companyId!).catch(() => null)])
      return { items: exps, rate: typeof adm?.commissionRate === 'number' ? adm.commissionRate : null }
    }, [uid, companyId])
  const items = data?.items ?? []
  const rate = data?.rate ?? null

  const openNew = () => { setEditing(undefined); setEditingOptions([]); setShowModal(true) }
  const openEdit = async (e: Experience) => {
    // Always the latest copy: the list on screen may be older than what an
    // admin or the AI connector has since saved.
    const [fresh, opts] = await Promise.all([getExperience(e.id!), getOptions(e.id!)])
    setEditing(fresh ?? e); setEditingOptions(opts); setShowModal(true)
  }

  const [catFilter, setCatFilter] = useState<string>('all')
  const [preview, setPreview] = useState<Experience | null>(null)
  useEscape(() => setPreview(null), !!preview)
  const [tablesOf, setTablesOf] = useState<Experience | null>(null)
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'unpublished'>('all')
  const [toDelete, setToDelete] = useState<Experience | null>(null)
  const [deleting, setDeleting] = useState(false)
  const handleDelete = async () => {
    if (!toDelete?.id) return
    setDeleting(true)
    await deleteExperience(toDelete.id)
    setToDelete(null); setDeleting(false)
    await load()
  }

  // Duplicate: a full copy (options included) saved as a DRAFT — never
  // straight to published, so a copy can't silently go live. The copy then
  // opens in the editor with the category picker on top, so "duplicate as
  // another category" (a hotel re-listing its restaurant under Dining) is
  // one click + one tile; a plain copy just closes the editor.
  // Publish and unpublish from the card (they used to be reachable only at the
  // bottom of the editor). Publishing needs the same three things the editor
  // asks for; until they are there the button opens the editor instead.
  const fr = locale === 'fr'
  const publishNeeds = (e: Experience) => [
    !e.img && (fr ? 'photo principale' : 'main photo'),
    !e.mapsLink && (fr ? 'lien Google Maps' : 'Google Maps link'),
    !e.cancellationPolicy?.tier && (fr ? 'conditions d’annulation' : 'cancellation policy'),
  ].filter(Boolean) as string[]
  const [statusBusyId, setStatusBusyId] = useState('')
  const [copiedId, setCopiedId] = useState('')
  const [confirmOffId, setConfirmOffId] = useState('')
  const changeStatus = async (e: Experience, status: 'published' | 'unpublished') => {
    if (!e.id || statusBusyId) return
    if (status === 'published' && !confirmGoLive(e, fr ? 'fr' : 'en')) return
    setStatusBusyId(e.id)
    try {
      await setExperienceStatus(e.id, status)
      await load()
      setToast(status === 'published' ? L('t_live') : L('t_unpub'))
    } catch (err) {
      console.error('listing status change failed:', err)
      setToast(fr ? 'La mise à jour a échoué. Réessayez.' : 'That did not update. Try again.')
    }
    setStatusBusyId(''); setConfirmOffId('')
    setTimeout(() => setToast(''), 3000)
  }
  const changeComingSoon = async (e: Experience, on: boolean) => {
    if (!e.id || statusBusyId) return
    setStatusBusyId(e.id)
    try {
      await setExperienceComingSoon(e.id, on)
      await load()
      setToast(on ? (fr ? '✓ Affichée « Bientôt disponible »' : '✓ Showing as coming soon') : (fr ? '✓ Réservations ouvertes' : '✓ Bookings are open'))
    } catch (err) {
      console.error('coming soon change failed:', err)
      setToast(fr ? 'La mise à jour a échoué. Réessayez.' : 'That did not update. Try again.')
    }
    setStatusBusyId('')
    setTimeout(() => setToast(''), 3000)
  }
  const cardBtn: React.CSSProperties = { minHeight: '36px', padding: '7px 8px', borderRadius: '9px', border: '1px solid var(--pf-border-strong)', background: 'transparent', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '11.5px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }

  const [dupBusyId, setDupBusyId] = useState('')
  const duplicate = async (e: Experience) => {
    if (!e.id || dupBusyId) return
    setDupBusyId(e.id)
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = e as Experience & { createdAt?: unknown; updatedAt?: unknown }
    const ref = await addExperience({
      ...rest,
      title: `${e.title} (${L('dup_copy')})`,
      status: 'draft', active: false, tag: null, rating: 0, reviews: 0, takenDownAt: null, takedownSkippedAt: null,
    })
    const opts = await getOptions(e.id)
    for (const o of opts) {
      const { id: _oid, ...orest } = o
      await addOption(ref.id, orest)
    }
    setDupBusyId('')
    await load()
    const copy = await getExperience(ref.id)
    if (copy) { setEditing(copy); setEditingOptions(opts.map(({ id: _oid, ...o }) => o as Option)); setShowModal(true) }
    setToast(L('t_dup')); setTimeout(() => setToast(''), 4000)
  }

  const [toast, setToast] = useState('')

  // ONE save path shared with the onboarding editor (saveExperienceWithOptions)
  // — the two surfaces can't drift. Toast tells the partner what happened.
  const handleSave = async (data: Partial<Experience>, groups: (OptionGroup & { options: Option[] })[]) => {
    if (!company?.id) return
    const { status } = await saveExperienceWithOptions({ companyName: company.name || '', existingId: editing?.id, data, groups, loadedUpdatedAt: updatedAtMs(editing) })
    setShowModal(false); setEditing(undefined)
    await load()
    setToast(status === 'published' ? L('t_live') : status === 'unpublished' ? L('t_unpub') : L('t_saved'))
    setTimeout(() => setToast(''), 3000)
  }

  // Jordan: filter by experience type — "if they just want to look at all
  // their activity experiences". Only categories the partner actually uses.
  const cats = [...new Set(items.map(e => e.category).filter(Boolean))] as string[]
  const needle = q.trim().toLowerCase()
  const searched = needle ? items.filter(e => [e.title, e.category, e.city, e.location].some(v => String(v || '').toLowerCase().includes(needle))) : items
  const byCat = catFilter === 'all' ? searched : searched.filter(e => e.category === catFilter)
  // Jordan/ChatGPT #11: Live / Draft / Unpublished — matters as listings grow.
  const shown = statusFilter === 'all' ? byCat : byCat.filter(e => e.status === statusFilter)
  const statusCount = (st: string) => byCat.filter(e => e.status === st).length

  return (
    <div className="pf-in">
      <ScreenHeader label={L('list_label')} title={L('list_title')} intro={L('list_intro')} />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '14px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          {items.length > 0 && ([['all', L('cat_all'), byCat.length], ['published', L('st_published'), statusCount('published')], ['draft', L('st_draft'), statusCount('draft')], ['unpublished', L('st_unpublished'), statusCount('unpublished')]] as const)
            .filter(([k, , n]) => k === 'all' || n > 0)
            .map(([k, label, n]) => (
            <button key={`s-${k}`} onClick={() => setStatusFilter(k)}
              style={{ padding: '6px 13px', borderRadius: '999px', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '11px', letterSpacing: '0.03em',
                border: `1px solid ${statusFilter === k ? 'var(--pf-border-strong)' : 'var(--pf-border)'}`,
                background: statusFilter === k ? 'var(--pf-card)' : 'transparent',
                color: statusFilter === k ? 'var(--pf-text)' : 'var(--pf-faint)' }}>
              {label} <span style={{ opacity: 0.6 }}>{n}</span>
            </button>
          ))}
          {cats.length > 1 && <span style={{ width: '1px', height: '18px', background: 'var(--pf-border)', margin: '0 4px' }} />}
          {cats.length > 1 && [['all', L('cat_all')] as const, ...cats.map(c => [c, c] as const)].map(([k, label]) => (
            <button key={k} onClick={() => setCatFilter(k)}
              style={{ padding: '6px 13px', borderRadius: '999px', cursor: 'pointer', fontFamily: 'var(--font-sans)', fontSize: '11px', letterSpacing: '0.03em', textTransform: 'capitalize',
                border: `1px solid ${catFilter === k ? 'var(--pf-gold)' : 'var(--pf-border)'}`,
                background: catFilter === k ? 'var(--pf-gold-soft)' : 'transparent',
                color: catFilter === k ? 'var(--pf-gold)' : 'var(--pf-faint)' }}>
              {label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <SearchInput value={q} onChange={setQ} clearLabel={L('search_clear')} placeholder={L('search_listings')} />
          <GhostButton onClick={() => router.push('/partner/listings/photos')}>{L('guest_photos')}</GhostButton>
          <PrimaryButton onClick={openNew}>+ {L('new_listing')}</PrimaryButton>
        </div>
      </div>

      {!loaded ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 15rem), 1fr))', gap: '12px' }}>
          <Skeleton height="170px" /><Skeleton height="170px" /><Skeleton height="170px" /><Skeleton height="170px" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={<LayoutGrid size={22} strokeWidth={1.75} />} title={L('list_empty_t')} body={L('list_empty_b')}
          action={<PrimaryButton onClick={openNew}>+ {L('new_listing')}</PrimaryButton>} />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 12.5rem), 1fr))', gap: '10px' }}>
          {shown.map(e => {
            const s = STATUS[e.status] ?? STATUS.draft
            return (
              <div key={e.id} onClick={() => openEdit(e)} role="button" tabIndex={0} className="pf-glass" style={{ ...cardShape, textAlign: 'left', cursor: 'pointer', padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', position: 'relative' }}>
                {/* Compact cover (Jordan: density over drama — the full
                    app-shaped preview lives in the editor). Landscape 16:9,
                    cover-fit so it still can't stretch. */}
                <div style={{ aspectRatio: '16 / 9', background: e.img ? `center/cover no-repeat url(${e.img})` : 'var(--pf-card-solid)', display: 'grid', placeItems: 'center', position: 'relative' }}>
                  {!e.img && <span style={{ ...eyebrow, opacity: 0.6, fontSize: '10px' }}>{locale === 'fr' ? 'Sans photo' : 'No photo'}</span>}
                  {/* Status reads at a glance: LIVE is solid, everything else quiet. */}
                  <span style={{ position: 'absolute', left: '8px', bottom: '8px', fontFamily: 'var(--font-sans)', fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', padding: '4px 9px', borderRadius: '999px',
                    background: e.status === 'published' ? 'var(--pf-success)' : 'rgba(10,14,24,0.72)',
                    color: e.status === 'published' ? '#0a0e18' : 'var(--pf-muted)',
                    border: e.status === 'published' ? 'none' : '1px solid var(--pf-border-strong)',
                    boxShadow: e.status === 'published' ? '0 0 14px color-mix(in srgb, var(--pf-success) 50%, transparent)' : 'none', fontWeight: e.status === 'published' ? 600 : 400 }}>
                    {e.status === 'published' ? (e.comingSoon ? (fr ? '◷ Bientôt' : '◷ Coming soon') : `● ${L(s.key)}`) : L(s.key)}
                  </span>
                </div>
                <div style={{ padding: '10px 12px 12px', flex: 1 }}>
                  <div style={{ ...eyebrow, fontSize: '10px', letterSpacing: '0.1em', marginBottom: '4px' }}>
                    {[e.category, e.city].filter(Boolean).join(' · ') || '—'}
                  </div>
                  <div style={{ fontFamily: 'var(--font-serif)', color: 'var(--pf-text)', fontSize: '13.5px', lineHeight: 1.25, marginBottom: '4px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{e.title || L('untitled')}</div>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-muted)' }}>
                    {e.price != null ? `${L('from')} ${formatAmount(e.price)} XOF` : (locale === 'fr' ? 'Sur réservation' : 'Reservation only')}
                  </div>
                  {e.status === 'unpublished' && e.takenDownAt && <div style={{ marginTop: '6px', fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-gold)' }}>{fr ? 'Retiré automatiquement' : 'Taken down automatically'}</div>}
                  {e.status !== 'published' && publishNeeds(e).length > 0 && (
                    <div style={{ marginTop: '6px', fontFamily: 'var(--font-sans)', fontSize: '10.5px', color: 'var(--pf-alert)', lineHeight: 1.4 }}>
                      {fr ? 'Manque pour publier : ' : 'Missing to publish: '}{publishNeeds(e).join(', ')}
                    </div>
                  )}
                </div>
                {/* Every action is a labelled button on the card. They used to
                    be three unlabelled icons, with Publish only inside the
                    editor (Arjun, 2 Dec 2026). */}
                <div onClick={(ev) => ev.stopPropagation()} style={{ padding: '0 12px 12px', display: 'grid', gap: '6px', cursor: 'default' }}>
                  {confirmOffId === e.id ? (
                    <>
                      <p style={{ margin: 0, fontFamily: 'var(--font-sans)', fontSize: '11.5px', color: 'var(--pf-text)', lineHeight: 1.45 }}>
                        {fr ? 'Retirer cette expérience de l’app ? Les clients ne la verront plus tout de suite.' : 'Take this listing out of the app? Guests stop seeing it straight away.'}
                      </p>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                        <button autoFocus onClick={() => setConfirmOffId('')} style={cardBtn}>{fr ? 'La garder en ligne' : 'Keep it live'}</button>
                        <button onClick={() => changeStatus(e, 'unpublished')} disabled={statusBusyId === e.id} style={{ ...cardBtn, border: '1px solid color-mix(in srgb, var(--pf-alert) 50%, transparent)', color: 'var(--pf-alert)' }}>{statusBusyId === e.id ? '…' : (fr ? 'Retirer' : 'Unpublish')}</button>
                      </div>
                    </>
                  ) : (
                    <>
                      {e.status === 'published' && e.comingSoon && (publishNeeds(e).length > 0 ? (
                        <button onClick={() => openEdit(e)} style={{ ...cardBtn, border: '1px solid var(--pf-gold)', color: 'var(--pf-gold)' }}>{fr ? 'Compléter pour ouvrir les réservations' : 'Finish to open bookings'}</button>
                      ) : (
                        <button onClick={() => changeComingSoon(e, false)} disabled={statusBusyId === e.id} style={{ ...cardBtn, border: 'none', background: 'var(--pf-gold-deep)', color: '#ebe8db' }}>{statusBusyId === e.id ? '…' : (fr ? 'Ouvrir les réservations' : 'Open bookings')}</button>
                      ))}
                      {e.status === 'published' && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                          <button onClick={() => { void navigator.clipboard?.writeText(listingLink(e.id!)); setCopiedId(e.id!); setTimeout(() => setCopiedId(''), 1500) }} style={cardBtn}>{copiedId === e.id ? (fr ? 'Copié' : 'Copied') : (fr ? 'Copier le lien' : 'Copy link')}</button>
                          <button onClick={() => void downloadQr(listingLink(e.id!), e.title)} style={cardBtn}>{fr ? 'Code QR' : 'QR code'}</button>
                        </div>
                      )}
                      {e.status === 'published' ? (
                        <button onClick={() => setConfirmOffId(e.id!)} style={cardBtn}>{fr ? 'Retirer de l’app' : 'Unpublish'}</button>
                      ) : (e.status === 'draft' || e.status === 'unpublished') && (publishNeeds(e).length > 0 ? (
                        <button onClick={() => openEdit(e)} style={{ ...cardBtn, border: '1px solid var(--pf-gold)', color: 'var(--pf-gold)' }}>{fr ? 'Compléter pour publier' : 'Finish to publish'}</button>
                      ) : (
                        <button onClick={() => changeStatus(e, 'published')} disabled={statusBusyId === e.id} style={{ ...cardBtn, border: 'none', background: 'var(--pf-gold-deep)', color: '#ebe8db' }}>{statusBusyId === e.id ? '…' : e.status === 'unpublished' && e.takenDownAt ? (fr ? 'Republier' : 'Republish') : (fr ? 'Publier' : 'Publish')}</button>
                      ))}
                      {/* Coming soon (Eric, Dec 4): out with the label, booking off. Needs only the main photo. */}
                      {(e.status === 'draft' || e.status === 'unpublished') && !!e.img && (
                        <button onClick={() => changeComingSoon(e, true)} disabled={statusBusyId === e.id} style={cardBtn}>{fr ? 'Afficher « Bientôt disponible »' : 'Show as coming soon'}</button>
                      )}
                      {e.optionGroups?.some((g) => g.kind === 'tables') && <button onClick={() => setTablesOf(e)} style={cardBtn}>Tables</button>}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                        <button onClick={() => openEdit(e)} style={cardBtn}>{fr ? 'Modifier' : 'Edit'}</button>
                        <button onClick={() => setPreview(e)} style={cardBtn}><Eye size={12} strokeWidth={1.75} /> {fr ? 'Aperçu' : 'Preview'}</button>
                        <button onClick={() => duplicate(e)} disabled={dupBusyId === e.id} style={{ ...cardBtn, opacity: dupBusyId === e.id ? 0.5 : 1 }}><Copy size={12} strokeWidth={1.75} /> {dupBusyId === e.id ? '…' : L('dup')}</button>
                        <button onClick={() => setToDelete(e)} style={{ ...cardBtn, border: '1px solid color-mix(in srgb, var(--pf-alert) 40%, transparent)', color: 'var(--pf-alert)' }}>{L('del')}</button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {tablesOf && <TableNight expId={tablesOf.id!} title={tablesOf.title} locale={fr ? 'fr' : 'en'} onClose={() => setTablesOf(null)} />}

      {preview && (
        <div onClick={() => setPreview(null)} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'var(--pf-scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '18px' }}>
          <div role="dialog" aria-modal="true" aria-label={L('preview_guest')} onClick={ev => ev.stopPropagation()} className="pf-glass" style={{ width: 'min(30rem, 100%)', maxHeight: '90dvh', overflowY: 'auto', borderRadius: '18px', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <span style={eyebrow}>{L('preview_guest')}</span>
              <button onClick={() => setPreview(null)} aria-label={L('close')} style={{ background: 'transparent', border: 'none', color: 'var(--pf-faint)', cursor: 'pointer', width: '40px', height: '40px', display: 'grid', placeItems: 'center' }}><X size={16} strokeWidth={1.75} /></button>
            </div>
            <ListingPreview exp={preview} companyName={company?.name} locale={locale} />
          </div>
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title={L('del_title')}
          note={L('del_note')}
          confirmLabel={L('del_confirm')}
          busyLabel={L('del_busy')}
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => setToDelete(null)}
        >
          <strong style={{ color: 'var(--pf-text)' }}>{toDelete.title || L('untitled')}</strong>
        </ConfirmDialog>
      )}

      {toast && (
        <div className="pf-in" style={{ position: 'fixed', bottom: '76px', left: '50%', transform: 'translateX(-50%)', zIndex: 90, background: 'var(--pf-sheet)', border: '1px solid var(--pf-border-strong)', borderRadius: '999px', padding: '10px 20px', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', letterSpacing: '0.03em', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
          {toast}
        </div>
      )}

      {showModal && company && (
        <ExperienceModal
          commissionRate={rate}
          providerId={uid}
          companyId={company.id!}
          companyName={company.name}
          defaultCategory={company.category}
          companyCategories={company.categories}
          defaultCity={company.city}
          experience={editing}
          existingOptions={editingOptions}
          onSave={handleSave}
          onClose={() => { setShowModal(false); setEditing(undefined) }}
        />
      )}
    </div>
  )
}
