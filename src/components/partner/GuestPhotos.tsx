'use client'
// The guest photo library: Palmera's (every business) and a business's own.
// Pick a listing once, then each photo goes in with one click.
import { useState } from 'react'
import { Check, Eye, EyeOff, ImageIcon, Plus } from 'lucide-react'
import { adminApi } from '@/lib/admin-client'
import { useSWRLite } from '@/lib/swr-lite'
import type { GuestPhoto, PhotoLibrary } from '@/lib/guest-photos'
import { EmptyState, GhostButton, Skeleton, fieldStyle } from './ui'

const T = {
  en: { allBiz: 'All businesses', allEvents: 'All events', addTo: 'Add to', pick: 'Choose a listing', add: 'Add', added: 'Added', full: 'Full', past: 'Past', hide: 'Hide', show: 'Show', hidden: 'Hidden', none: 'No guest photos yet', other: 'Not recorded', failed: 'That did not work. Please try again.' },
  fr: { allBiz: 'Tous les établissements', allEvents: 'Tous les événements', addTo: 'Ajouter à', pick: 'Choisir une annonce', add: 'Ajouter', added: 'Ajoutée', full: 'Complet', past: 'Passé', hide: 'Masquer', show: 'Afficher', hidden: 'Masquée', none: 'Aucune photo de clients', other: 'Non renseigné', failed: 'Une erreur est survenue. Réessayez.' },
}
const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)' }
const select: React.CSSProperties = { ...fieldStyle, width: 'auto', maxWidth: '100%', minWidth: 0 }
const keyOf = (p: Pick<GuestPhoto, 'reviewId' | 'url'>) => `${p.reviewId} ${p.url}`

/** `companyId` null = Palmera: every business, and photos can be hidden. */
export default function GuestPhotos({ companyId, lang }: { companyId: string | null; lang: 'en' | 'fr' }) {
  const s = T[lang], admin = companyId === null
  const api = admin ? '/api/admin/guest-photos' : '/api/partner/guest-photos'
  const { data, loaded, error: loadError, reload } = useSWRLite(`guest-photos:${companyId ?? 'all'}`,
    () => adminApi<PhotoLibrary>('GET', admin ? api : `${api}?companyId=${encodeURIComponent(companyId)}`), [companyId])
  const [biz, setBiz] = useState(''), [event, setEvent] = useState(''), [target, setTarget] = useState('')
  const [busy, setBusy] = useState(''), [error, setError] = useState('')
  const all = data?.photos ?? [], listings = data?.listings ?? []
  const inBiz = all.filter((p) => !biz || (p.companyId ?? '-') === biz)
  const eventKey = (p: GuestPhoto) => p.experienceId ?? '-'
  const shown = inBiz.filter((p) => !event || eventKey(p) === event)
  const names = (rows: GuestPhoto[], id: (p: GuestPhoto) => string, name: (p: GuestPhoto) => string) =>
    [...new Map(rows.map((p) => [id(p), name(p) || s.other])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const day = (v: string | null) => (v ? new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Dakar' }).format(new Date(v)) : '')
  const chosen = listings.find((l) => l.id === target)
  const act = async (p: GuestPhoto, run: () => Promise<unknown>) => {
    setBusy(keyOf(p)); setError('')
    try { await run(); await reload() } catch (e) { setError(admin ? (e as Error).message : s.failed) }
    setBusy('')
  }
  if (!loaded && !data) return <Skeleton height="260px" />
  if (!data && loadError) return <p role="alert" style={{ ...small, color: 'var(--pf-alert)' }}>{s.failed}</p>
  if (!all.length) return error ? <p role="alert" style={{ ...small, color: 'var(--pf-alert)' }}>{error}</p> : <EmptyState icon={<ImageIcon size={22} strokeWidth={1.75} />} title={s.none} />
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginBottom: '16px' }}>
        {admin && <select aria-label={s.allBiz} value={biz} onChange={(e) => { setBiz(e.target.value); setEvent('') }} style={select}>
          <option value="">{s.allBiz}</option>{names(all, (p) => p.companyId ?? '-', (p) => p.business).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>}
        <select aria-label={s.allEvents} value={event} onChange={(e) => setEvent(e.target.value)} style={select}>
          <option value="">{s.allEvents}</option>{names(inBiz, eventKey, (p) => p.experience).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
        <label style={{ ...small, display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto', maxWidth: '100%' }}>{s.addTo}
          <select value={target} onChange={(e) => setTarget(e.target.value)} style={select}>
            <option value="">{s.pick}</option>
            {listings.map((l) => <option key={l.id} value={l.id}>{[admin && l.business, l.title, l.past && s.past, `${l.count}/${data!.max}`].filter(Boolean).join(' · ')}</option>)}
          </select>
        </label>
      </div>
      {error && <p role="alert" style={{ ...small, color: 'var(--pf-alert)', margin: '0 0 12px' }}>{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 11rem), 1fr))', gap: '12px' }}>
        {shown.map((p) => {
          const there = !!chosen && p.usedIn.includes(chosen.id), full = !!chosen && !there && chosen.count >= data!.max
          return (
            <figure key={keyOf(p)} className="pf-glass" style={{ margin: 0, borderRadius: '16px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              {p.video
                ? <video src={p.url} controls muted playsInline preload="metadata" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', opacity: p.hidden ? 0.35 : 1 }} />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={p.url} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', opacity: p.hidden ? 0.35 : 1 }} />}
              <figcaption style={{ padding: '10px 12px 12px', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ ...small, color: 'var(--pf-text)', fontWeight: 600, overflowWrap: 'anywhere' }}>{p.experience || s.other}</div>
                  <div style={{ ...small, marginTop: '2px' }}>{[p.guest, day(p.eventAt ?? p.at), p.hidden && s.hidden].filter(Boolean).join(' · ')}</div>
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {!p.hidden && <GhostButton disabled={!chosen || there || full || !!busy} onClick={() => act(p, () => adminApi('POST', api, { ...(admin ? {} : { companyId }), reviewId: p.reviewId, url: p.url, listingId: target }))}>
                    {there ? <Check size={14} /> : <Plus size={14} />} {there ? s.added : full ? s.full : s.add}
                  </GhostButton>}
                  {admin && <GhostButton disabled={!!busy} onClick={() => act(p, () => adminApi('PATCH', api, { reviewId: p.reviewId, url: p.url, hidden: !p.hidden }))}>
                    {p.hidden ? <Eye size={14} /> : <EyeOff size={14} />} {p.hidden ? s.show : s.hide}
                  </GhostButton>}
                </div>
              </figcaption>
            </figure>
          )
        })}
      </div>
    </div>
  )
}
