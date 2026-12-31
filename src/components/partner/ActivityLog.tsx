'use client'
// The team activity log as people read it (Jordan, Dec 24 to 28 list: 91).
import { useState } from 'react'
import { useSWRLite } from '@/lib/swr-lite'
import { adminApi } from '@/lib/admin-client'
import { formatAmount } from '@/lib/money'
import type { ActivityEntry, ActivityKind, Change, Value } from '@/lib/activity'
import { Skeleton, EmptyState, fieldStyle } from './ui'
import { History } from 'lucide-react'

type Lang = 'en' | 'fr'
const KIND: Record<ActivityKind, { en: string; fr: string }> = {
  listing: { en: 'Events and prices', fr: 'Événements et prix' }, booking: { en: 'Reservations', fr: 'Réservations' }, team: { en: 'Team', fr: 'Équipe' },
  business: { en: 'Business profile', fr: 'Profil' }, payout: { en: 'Payout details', fr: 'Coordonnées de versement' },
}
const FIELD: Record<string, [string, string]> = {
  title: ['Name', 'Nom'], name: ['Name', 'Nom'], legalName: ['Legal name', 'Raison sociale'], description: ['Description', 'Description'], price: ['Price', 'Prix'], priceUnit: ['Price per', 'Prix par'], mode: ['Booking type', 'Type de réservation'],
  status: ['Status', 'Statut'], confirmationType: ['Confirmation', 'Confirmation'], comingSoon: ['Coming soon', 'Bientôt'], priceOnRequest: ['Price on request', 'Prix sur demande'], minAge: ['Minimum age', 'Âge minimum'],
  eventDate: ['Date', 'Date'], eventEnd: ['End', 'Fin'], schedule: ['Opening times', 'Horaires'], closedDays: ['Closed days', 'Jours fermés'], availability: ['Opening times', 'Horaires'], minGuests: ['Minimum guests', 'Minimum de personnes'], maxGuests: ['Maximum guests', 'Maximum de personnes'],
  totalSpots: ['Places', 'Places'], location: ['Place', 'Lieu'], city: ['City', 'Ville'], mapsLink: ['Map link', 'Lien de la carte'], address: ['Address', 'Adresse'], category: ['Category', 'Catégorie'], subcategory: ['Category', 'Catégorie'],
  img: ['Main photo', 'Photo principale'], gallery: ['Photos', 'Photos'], webPhoto: ['Website photo', 'Photo du site'], webPhotoPhone: ['Website photo (phone)', 'Photo du site (mobile)'], webCheckout: ['Sold on the website', 'En vente sur le site'], shownOn: ['Shown on', 'Visible sur'],
  soldOnWebsite: ['Sold on the website', 'En vente sur le site'], cancellationPolicy: ['Cancellation', 'Annulation'], cancelDeadlineHours: ['Free cancellation (hours)', 'Annulation gratuite (heures)'], seasonalPrices: ['Seasonal prices', 'Prix de saison'],
  occupancyPrices: ['Prices by guests', 'Prix par personnes'], pricesByPlan: ['Prices by table', 'Prix par table'], dayUse: ['Day use', 'Journée'], includes: ['Included', 'Inclus'], excludes: ['Not included', 'Non inclus'], highlights: ['Highlights', 'Points forts'],
  menus: ['Menu', 'Menu'], menuUrl: ['Menu', 'Menu'], womenOnly: ['Women only', 'Réservé aux femmes'], private: ['Private', 'Privé'], orderAtEvent: ['Orders at the event', 'Commandes sur place'], dressCode: ['Dress code', 'Tenue'],
  active: ['On sale', 'En vente'], soldOut: ['Sold out', 'Complet'], salesPaused: ['Sales paused', 'Ventes en pause'], stockPerNight: ['Number for sale', 'Quantité en vente'], soldOutside: ['Sold outside Palmera', 'Vendus hors Palmera'], maxQuantityPerBooking: ['Maximum per booking', 'Maximum par réservation'],
  availableUntil: ['On sale until', 'En vente jusqu’au'], peopleIncluded: ['People included', 'Personnes incluses'], phone: ['Phone', 'Téléphone'], whatsapp: ['WhatsApp', 'WhatsApp'], email: ['Email', 'E-mail'], instagram: ['Instagram', 'Instagram'], tiktok: ['TikTok', 'TikTok'],
  websiteOrSocial: ['Website', 'Site'], logo: ['Logo', 'Logo'], heroPhoto: ['Cover photo', 'Photo de couverture'], locations: ['Locations', 'Adresses'], operations: ['Operations', 'Opérations'], managerPages: ['Tabs for Managers', 'Onglets des Managers'],
  role: ['Role', 'Rôle'], scheduledFor: ['Date', 'Date'], proposedTime: ['Other time suggested', 'Autre horaire proposé'], refundState: ['Refund', 'Remboursement'], payoutDetails: ['Payout details', 'Coordonnées de versement'],
}
const WORD: Record<string, [string, string]> = {
  published: ['live', 'en ligne'], unpublished: ['not live', 'hors ligne'], draft: ['draft', 'brouillon'], pending_review: ['in review', 'en vérification'], archived: ['archived', 'archivé'], pending: ['pending', 'en attente'], confirmed: ['confirmed', 'confirmée'],
  declined: ['declined', 'refusée'], cancelled: ['cancelled', 'annulée'], completed: ['completed', 'terminée'], no_show: ['no-show', 'absent'], active: ['on the team', 'dans l’équipe'], revoked: ['removed', 'retiré'], paid: ['paid', 'payant'], reservation: ['free reservation', 'réservation gratuite'],
  admin: ['Admin', 'Admin'], manager: ['Manager', 'Manager'], door: ['Door', 'Porte'], bartender: ['Bartender', 'Barman'], waiter: ['Waiter', 'Serveur'], owner: ['Owner', 'Propriétaire'], palmera: ['Palmera', 'Palmera'], claude: ['Claude', 'Claude'],
  refunded: ['refunded', 'remboursé'], processing: ['in progress', 'en cours'], manual_review: ['needs action', 'à traiter'], none: ['none', 'aucun'], app: ['the app', 'l’app'], website: ['the website', 'le site'], both: ['the app and the website', 'l’app et le site'], instant: ['instant', 'immédiate'], provider_confirmed: ['by the business', 'par l’établissement'],
}
const T = {
  en: { everyone: 'Everyone', every: 'All changes', empty: 'No changes yet', to: 'to', changed: 'changed', added: 'added', removed: 'removed', created: 'created', deleted: 'deleted', invited: 'invited', on: 'on', off: 'off', nothing: 'none', more: 'Show more', error: 'Could not load. Try again.' },
  fr: { everyone: 'Tout le monde', every: 'Tous les changements', empty: 'Aucun changement', to: '→', changed: 'modifié', added: 'ajouté', removed: 'retiré', created: 'créé', deleted: 'supprimé', invited: 'invité', on: 'oui', off: 'non', nothing: 'aucun', more: 'Voir plus', error: 'Impossible de charger. Réessayez.' },
} as const

export function changeLine(c: Change, lang: Lang): string {
  const s = T[lang], i = lang === 'fr' ? 1 : 0
  const money = c.field === 'price' || c.field === 'added' || c.field === 'removed'
  const show = (v: Value): string => {
    if (v === null || v === '') return money ? `0 F` : ['active', 'soldOnWebsite'].includes(c.field) ? s.on : s.nothing
    if (typeof v === 'boolean') return v ? s.on : s.off
    if (typeof v === 'number') return money ? `${formatAmount(v)} F` : String(v)
    if (/^\d{4}-\d\d-\d\dT/.test(v)) return new Date(v).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    return WORD[v]?.[i] ?? v
  }
  if (c.field === 'added' || c.field === 'removed') return `${c.item} ${s[c.field]}${(c.to ?? c.from) ? ` (${show(c.to ?? c.from)})` : ''}`
  const label = [c.item, FIELD[c.field]?.[i] ?? c.field].filter(Boolean).join(' · ')
  if (c.from === null && c.to === null) return `${label} ${s.changed}`
  if (c.field === 'role' && c.from === null) return `${label}: ${show(c.to)}`
  // A switch that was never set counts as off, so say where it is now.
  if (typeof (c.to ?? c.from) === 'boolean') return `${label}: ${c.to === null ? (c.field === 'soldOnWebsite' ? s.on : s.off) : show(c.to)}`
  return `${label} ${show(c.from)} ${s.to} ${show(c.to)}`
}

export default function ActivityLog({ companyId, lang }: { companyId: string; lang: Lang }) {
  const s = T[lang], i = lang === 'fr' ? 1 : 0
  const { data, loaded, error } = useSWRLite(`activity:${companyId}`, () => adminApi<{ entries: ActivityEntry[] }>('GET', `/api/partner/activity?companyId=${companyId}`).then((r) => r.entries), [companyId])
  const [who, setWho] = useState(''), [kind, setKind] = useState(''), [n, setN] = useState(60)
  if (!loaded) return <Skeleton height="260px" />
  if (error && !data) return <p role="alert" style={{ fontFamily: 'var(--font-sans)', color: 'var(--pf-alert)', fontSize: '13px' }}>{s.error}</p>
  const all = data ?? []
  if (!all.length) return <EmptyState icon={<History size={22} strokeWidth={1.75} />} title={s.empty} />
  const rows = all.filter((e) => (!who || e.who === who) && (!kind || e.kind === kind))
  const field: React.CSSProperties = { ...fieldStyle, width: 'auto', maxWidth: '100%', padding: '8px 10px', fontSize: '12.5px' }
  const sans: React.CSSProperties = { fontFamily: 'var(--font-sans)' }
  return (
    <div style={{ display: 'grid', gap: '14px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
        <select aria-label={s.everyone} value={who} onChange={(e) => setWho(e.target.value)} style={field}>
          <option value="">{s.everyone}</option>{[...new Set(all.map((e) => e.who))].sort().map((w) => <option key={w}>{w}</option>)}
        </select>
        <select aria-label={s.every} value={kind} onChange={(e) => setKind(e.target.value)} style={field}>
          <option value="">{s.every}</option>{(Object.keys(KIND) as ActivityKind[]).filter((k) => all.some((e) => e.kind === k)).map((k) => <option key={k} value={k}>{KIND[k][lang]}</option>)}
        </select>
      </div>
      <div className="pf-glass" style={{ borderRadius: '16px', overflow: 'hidden' }}>
        {rows.length === 0 && <p style={{ ...sans, color: 'var(--pf-muted)', fontSize: '13px', margin: 0, padding: '16px 18px' }}>{s.empty}</p>}
        {rows.slice(0, n).map((e, x) => (
          <div key={e.id} style={{ ...sans, display: 'flex', flexWrap: 'wrap', gap: '4px 16px', padding: '14px 18px', borderTop: x ? '1px solid var(--pf-border)' : 'none' }}>
            <div style={{ flex: '1 1 18rem', minWidth: 0 }}>
              <div style={{ fontSize: '13.5px', color: 'var(--pf-text)', overflowWrap: 'anywhere' }}>
                {e.note || <><strong style={{ fontWeight: 600 }}>{e.title}</strong>{e.action !== 'changed' ? ` ${e.kind === 'team' ? s.invited : s[e.action]}` : ''}</>}
              </div>
              {(e.changes ?? []).map((c, k) => <div key={k} style={{ fontSize: '12.5px', color: 'var(--pf-muted)', marginTop: '3px', overflowWrap: 'anywhere' }}>{changeLine(c, lang)}</div>)}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--pf-muted)' }}>
              {e.who}{e.role !== 'claude' && e.role !== 'palmera' ? ` · ${WORD[e.role]?.[i] ?? e.role}` : ''}
              <div style={{ color: 'var(--pf-faint)', fontVariantNumeric: 'tabular-nums' }}>{e.at ? new Date(e.at).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</div>
            </div>
          </div>
        ))}
      </div>
      {rows.length > n && <button type="button" onClick={() => setN(n + 60)} style={{ ...sans, justifySelf: 'center', background: 'transparent', border: '1px solid var(--pf-border-strong)', borderRadius: '999px', padding: '10px 18px', minHeight: '40px', color: 'var(--pf-gold)', fontSize: '12.5px', cursor: 'pointer' }}>{s.more}</button>}
    </div>
  )
}
