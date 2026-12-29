'use client'
// One option's door and sales settings (Jordan, Dec 17 to Dec 19): wristband,
// entry included, only with a table, every guest a member, how many are on
// sale at a time, paused, a table's bottles, and the option's checkout link
// with its QR code. Controls only: each label says what it does.
import { toDate } from '@/lib/money'
import TablePlan from './TablePlan'
import { useState } from 'react'
import type { Option } from '@/lib/schema'

const S = {
  fr: { wrist: 'Bracelet', none: '—', white: 'Blanc', blue: 'Bleu', gold: 'Or', custom: 'Autre', entry: 'Entrée incluse', table: 'Seulement avec une table',
        members: 'Chaque invité sur Palmera', batch: 'En vente à la fois', all: 'Tout', paused: 'Ventes en pause', web: 'En vente sur le site', bottles: 'Bouteilles', noBottles: 'Aucune',
        picks: 'Au choix du client', set: 'Fixes', list: 'Bouteilles, séparées par des virgules', incl: 'Incluses', link: 'Lien de paiement', copy: 'Copier', copied: 'Copié', qr: 'QR code (PNG)', addOn: 'Seulement dans « Ajouter à la réservation »', addOnFor: 'Avec une réservation sur', color: 'Couleur', soldOutAt: 'Épuisé à partir de', adult: 'Avec un adulte payant (2 max)', from: 'Du', to: 'Au', saveFirst: 'Enregistrez pour obtenir le lien' },
  en: { wrist: 'Wristband', none: '—', white: 'White', blue: 'Blue', gold: 'Gold', custom: 'Other', entry: 'Entry included', table: 'Only with a table',
        members: 'Every guest on Palmera', batch: 'On sale at a time', all: 'All', paused: 'Sales paused', web: 'Sold on the website', bottles: 'Bottles', noBottles: 'None',
        picks: 'Guest picks', set: 'Set bottles', list: 'Bottles, separated by commas', incl: 'Included', link: 'Checkout link', copy: 'Copy', copied: 'Copied', qr: 'QR code (PNG)', addOn: 'Only in “Add to booking”', addOnFor: 'With a booking on', color: 'Colour', soldOutAt: 'Sold out from', adult: 'With a paying adult (2 each)', from: 'From', to: 'To', saveFirst: 'Save to get the link' },
}
const PRESET = ['white', 'blue', 'gold']
export const WRIST_HEX: Record<string, string> = { white: '#ffffff', blue: '#2f6fed', gold: '#bb9332' }

/** The link that opens the app on checkout with this option picked. */
export const checkoutLink = (experienceId: string, optionId?: string | null, qty = 1) =>
  `https://palmera.web.app/e/${experienceId}${optionId ? `?o=${optionId}&q=${qty}` : ''}`

/** The listing's own web link: opens the app, else the store. */
export const listingLink = (experienceId: string) => `https://www.palmeraexp.com/l/${experienceId}`

/** A print-quality QR code for a link, downloaded as a PNG. */
export async function downloadQr(url: string, fileName: string) {
  const QR = (await import('qrcode')).default
  const data = await QR.toDataURL(url, { width: 1600, margin: 2, errorCorrectionLevel: 'M' })
  const a = document.createElement('a')
  a.href = data
  a.download = `${fileName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'palmera'}-qr.png`
  a.click()
}

export default function OptionExtras({ o, kind, locale, experienceId, onChange, siblings = [], planUrl, onWebsite }: {
  /** The listing is on palmeraexp.com. */
  onWebsite?: boolean
  planUrl?: string | null
  /** The business's other listings: a booking on one can unlock this option. */
  siblings?: { id: string; title: string }[]
  o: Option & { _isNew?: boolean }
  kind: string | null | undefined
  locale: 'fr' | 'en'
  experienceId?: string | null
  onChange: (patch: Partial<Option>) => void
}) {
  const T = S[locale]
  const [copied, setCopied] = useState(false)
  const counted = kind === 'tables' || kind === 'tickets'
  const w = (o.wristband || '').toLowerCase()
  const custom = !!o.wristband && !PRESET.includes(w)
  const [customOpen, setCustomOpen] = useState(custom)
  const text: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '0.75rem', color: 'var(--db-text)' }
  const mini: React.CSSProperties = { ...text, display: 'block', fontSize: '0.6875rem', color: 'var(--db-text-muted)', marginBottom: '0.25rem' }
  const box: React.CSSProperties = { ...text, background: 'var(--db-input-bg, transparent)', border: '1px solid var(--db-border)', borderRadius: '0.5rem', padding: '0.375rem 0.5rem', minHeight: '1.875rem' }
  const check = (label: string, on: boolean, set: (v: boolean) => void) => (
    <label style={{ ...text, display: 'flex', gap: '0.375rem', alignItems: 'center', cursor: 'pointer', minHeight: '1.875rem' }}>
      <input type="checkbox" checked={on} style={{ accentColor: 'var(--db-gold)' }} onChange={(e) => set(e.target.checked)} />{label}
    </label>
  )
  const link = experienceId && o.id && !o._isNew ? checkoutLink(experienceId, o.id) : null
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.625rem 1.25rem', alignItems: 'flex-end', marginTop: '0.625rem' }}>
      <div>
        <label style={mini}>{T.wrist}</label>
        <div style={{ display: 'flex', gap: '0.375rem', alignItems: 'center' }}>
          {w && <span aria-hidden style={{ width: '0.875rem', height: '0.875rem', borderRadius: '50%', border: '1px solid var(--db-border)', background: WRIST_HEX[w] || 'var(--db-gold)' }} />}
          <select aria-label={T.wrist} style={box} value={customOpen ? 'custom' : w}
            onChange={(e) => { const v = e.target.value; if (v === 'custom') { setCustomOpen(true); onChange({ wristband: custom ? o.wristband : '' }) } else { setCustomOpen(false); onChange({ wristband: v || null }) } }}>
            <option value="">{T.none}</option>
            <option value="white">{T.white}</option><option value="blue">{T.blue}</option><option value="gold">{T.gold}</option>
            <option value="custom">{T.custom}</option>
          </select>
          {customOpen && <input aria-label={`${T.wrist} ${T.custom}`} style={{ ...box, width: '6.5rem' }} maxLength={24} value={custom ? (o.wristband || '') : ''} onChange={(e) => onChange({ wristband: e.target.value })} />}
        </div>
      </div>
      {kind === 'tables' && (
        <div>
          <label style={mini}>{T.color}</label>
          <div style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
            {['#2D6BFF', '#F0A020', '#9B30FF', '#1FA971', '#E03A3A', '#F2C230'].map((c) => <button key={c} type="button" aria-label={c} aria-pressed={o.color === c} onClick={() => onChange({ color: o.color === c ? null : c })} style={{ width: '1.625rem', height: '1.625rem', borderRadius: '0.375rem', background: c, cursor: 'pointer', border: o.color === c ? '2px solid var(--db-text)' : '1px solid var(--db-border)' }} />)}
            <input type="color" aria-label={T.color} value={o.color || '#BB9332'} onChange={(e) => onChange({ color: e.target.value.toUpperCase() })} style={{ width: '1.875rem', height: '1.875rem', padding: 0, border: 'none', background: 'none', cursor: 'pointer' }} />
          </div>
        </div>
      )}
      {counted && (
        <div>
          <label style={mini}>{T.soldOutAt}</label>
          <input type="datetime-local" aria-label={T.soldOutAt} style={box} value={toDate(o.soldOutAt)?.toISOString().slice(0, 16) ?? ''}
            onChange={(e) => { const d = e.target.value ? new Date(`${e.target.value}:00Z`) : null; onChange({ soldOutAt: (d && !isNaN(d.getTime()) ? d : null) as unknown as Option['soldOutAt'] }) }} />
        </div>
      )}
      {(kind === 'tickets' || kind === 'extra_guests') && o.price === 0 && check(T.adult, !!o.withPayingAdult, (v) => onChange({ withPayingAdult: v }))}
      {check(T.entry, o.entryIncluded ?? kind === 'tables', (v) => onChange({ entryIncluded: v }))}
      {kind === 'extra_guests' && check(T.table, o.requiresTable ?? /extra guest|invit[ée] supp/i.test(o.name || ''), (v) => onChange({ requiresTable: v }))}
      {check(T.members, !!o.guestsMustBeMembers, (v) => onChange({ guestsMustBeMembers: v }))}
      {counted && o.stockPerNight != null && (
        <div>
          <label style={mini}>{T.batch}</label>
          <input inputMode="numeric" aria-label={T.batch} placeholder={T.all} style={{ ...box, width: '4.5rem', textAlign: 'center' }} value={o.releaseBatch || ''}
            onChange={(e) => { const n = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10); onChange({ releaseBatch: n > 0 ? Math.min(1000, n) : null }) }} />
        </div>
      )}
      {onWebsite && check(T.web, o.soldOnWebsite !== false, (v) => onChange({ soldOnWebsite: v }))}
      {counted && check(T.paused, !!o.salesPaused, (v) => onChange({ salesPaused: v }))}
      {kind === 'tables' && (
        <>
          <div>
            <label style={mini}>{T.bottles}</label>
            <select aria-label={T.bottles} style={box} value={o.bottleMode || ''} onChange={(e) => onChange({ bottleMode: (e.target.value || null) as Option['bottleMode'], ...(e.target.value ? {} : { bottles: null, bottlesIncluded: null }) })}>
              <option value="">{T.noBottles}</option><option value="guest_picks">{T.picks}</option><option value="set">{T.set}</option>
            </select>
          </div>
          {o.bottleMode && (
            <>
              <div style={{ flex: '1 1 14rem' }}>
                <label style={mini}>{T.list}</label>
                <input aria-label={T.list} style={{ ...box, width: '100%' }} placeholder="Tequila, Whiskey, Vodka, Champagne" defaultValue={(o.bottles || []).join(', ')}
                  onBlur={(e) => onChange({ bottles: e.target.value.split(',').map((b) => b.trim()).filter(Boolean) })} />
              </div>
              {o.bottleMode === 'guest_picks' && (
                <div>
                  <label style={mini}>{T.incl}</label>
                  <input inputMode="numeric" aria-label={T.incl} style={{ ...box, width: '3.5rem', textAlign: 'center' }} value={o.bottlesIncluded ?? 3}
                    onChange={(e) => { const n = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10); onChange({ bottlesIncluded: n > 0 ? Math.min(20, n) : null }) }} />
                </div>
              )}
            </>
          )}
        </>
      )}
      {kind === 'tables' && <TablePlan o={o} planUrl={planUrl} locale={locale} onChange={onChange} box={box} mini={mini} />}
      {siblings.length > 0 && check(T.addOn, !!o.addOnOnly, (v) => onChange(v ? { addOnOnly: { listingIds: [], from: null, to: null } } : { addOnOnly: null, active: true }))}
      {o.addOnOnly && (
        <div style={{ flex: '1 1 100%', display: 'flex', flexWrap: 'wrap', gap: '0.375rem 1rem', alignItems: 'center' }}>
          <span style={mini}>{T.addOnFor}</span>
          {siblings.map((l) => <span key={l.id}>{check(l.title, o.addOnOnly!.listingIds.includes(l.id), (v) => onChange({ addOnOnly: { ...o.addOnOnly!, listingIds: v ? [...o.addOnOnly!.listingIds, l.id] : o.addOnOnly!.listingIds.filter((x) => x !== l.id) } }))}</span>)}
          {(['from', 'to'] as const).map((k) => (
            <label key={k} style={{ ...text, display: 'flex', gap: '0.375rem', alignItems: 'center' }}>{T[k]}<input type="date" style={box} value={o.addOnOnly![k] || ''} onChange={(e) => onChange({ addOnOnly: { ...o.addOnOnly!, [k]: e.target.value || null } })} /></label>
          ))}
        </div>
      )}
      <div style={{ marginLeft: 'auto' }}>
        <label style={mini}>{T.link}</label>
        {link ? (
          <div style={{ display: 'flex', gap: '0.375rem' }}>
            <button type="button" style={{ ...box, cursor: 'pointer' }} onClick={() => { void navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? T.copied : T.copy}</button>
            <button type="button" style={{ ...box, cursor: 'pointer', borderColor: 'var(--db-border-gold)', color: 'var(--db-gold)' }} onClick={() => void downloadQr(link, o.name || 'option')}>{T.qr}</button>
          </div>
        ) : <span style={{ ...text, color: 'var(--db-text-faint)' }}>{T.saveFirst}</span>}
      </div>
    </div>
  )
}
