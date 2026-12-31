'use client'
// Codes a business gives out (Jordan, #69): create, pause, see uses. Used by
// the partner page and the admin company page.
import { useCallback, useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { formatXOF } from '@/lib/money'
import { CODE_RE, cleanCode } from '@/lib/discount-shape'
import type { CodeListing, CodeRow } from '@/lib/discounts'
import type { ClientListView } from '@/lib/client-lists'
import type { PastGuest } from '@/lib/vips'
import { Chip, GhostButton, PrimaryButton, Segmented, SettingRow, Skeleton, Switch, fieldStyle } from './ui'

const STR = {
  en: { title: 'Codes', soon: 'Not usable by guests yet', make: 'New code', close: 'Close', code: 'Code', off: 'Takes off', pct: '%', amt: 'XOF', where: 'Works on', all: 'Everything', some: 'Some listings', opts: 'Options', allOpts: 'All', someOpts: 'Some', uses: 'Uses', any: 'No limit', until: 'Last day', who: 'For', every: 'Everyone', chosen: 'Chosen people', none: 'Nobody on Palmera in your guests or clients yet', create: 'Create',
    used: (n: number, m: number | null) => (m === null ? `${n} used` : `${n} of ${m} used`), people: (n: number) => (n === 1 ? '1 person' : `${n} people`), lists: (n: number) => (n === 1 ? '1 listing' : `${n} listings`), nOpts: (n: number) => (n === 1 ? '1 option' : `${n} options`), ended: 'Ended', gone: 'All used', to: 'until' },
  fr: { title: 'Codes promo', soon: 'Pas encore actifs pour les clients', make: 'Nouveau code', close: 'Fermer', code: 'Code', off: 'Réduction', pct: '%', amt: 'XOF', where: 'Valable sur', all: 'Tout', some: 'Certaines annonces', opts: 'Options', allOpts: 'Toutes', someOpts: 'Certaines', uses: 'Utilisations', any: 'Sans limite', until: 'Dernier jour', who: 'Pour', every: 'Tout le monde', chosen: 'Personnes choisies', none: 'Personne sur Palmera dans vos clients pour l’instant', create: 'Créer',
    used: (n: number, m: number | null) => (m === null ? `${n} utilisés` : `${n} sur ${m} utilisés`), people: (n: number) => (n === 1 ? '1 personne' : `${n} personnes`), lists: (n: number) => (n === 1 ? '1 annonce' : `${n} annonces`), nOpts: (n: number) => (n === 1 ? '1 option' : `${n} options`), ended: 'Terminé', gone: 'Épuisé', to: 'jusqu’au' },
}
const sans: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }
const box: React.CSSProperties = { padding: '16px 20px', borderRadius: '16px', marginBottom: '16px', maxWidth: '860px' }
const small: React.CSSProperties = { ...fieldStyle, width: '150px' }
const EMPTY = { code: '', kind: 'percent' as 'percent' | 'amount', value: '', where: 'all' as 'all' | 'some', exps: [] as string[], opt: 'all' as 'all' | 'some', opts: [] as string[], maxUses: '', expiresAt: '', who: 'all' as 'all' | 'some', people: [] as string[] }

function Picks({ items, value, onChange }: { items: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div style={{ maxHeight: '220px', overflow: 'auto', display: 'grid', gap: '2px', paddingBottom: '10px' }}>
      {items.map((i) => (
        <label key={i.id} style={{ ...sans, display: 'flex', gap: '10px', alignItems: 'center', padding: '6px 0' }}>
          <input type="checkbox" checked={value.includes(i.id)} onChange={(e) => onChange(e.target.checked ? [...value, i.id] : value.filter((x) => x !== i.id))} />{i.label}
        </label>
      ))}
    </div>
  )
}

export default function CodesPanel({ companyId, locale, onClosed }: { companyId: string; locale: 'fr' | 'en'; /** Palmera has not opened codes. */ onClosed?: () => void }) {
  const S = STR[locale], api = '/api/partner/codes'
  const [d, setD] = useState<{ live: boolean; admin: boolean; codes: CodeRow[]; listings: CodeListing[] } | null>(null)
  const [people, setPeople] = useState<{ id: string; label: string }[] | null>(null)
  const [f, setF] = useState(EMPTY), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const load = useCallback(() => adminApi<NonNullable<typeof d>>('GET', `${api}?companyId=${encodeURIComponent(companyId)}`).then(setD), [companyId])
  useEffect(() => { load().catch((e) => setError((e as Error).message)) }, [load])
  const closed = !!d && !d.live && !d.admin
  useEffect(() => { if (closed) onClosed?.() }, [closed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (f.who !== 'some' || people) return
    const id = encodeURIComponent(companyId)
    Promise.all([adminApi<{ guests: PastGuest[] }>('GET', `/api/partner/guests?companyId=${id}`), adminApi<ClientListView>('GET', `/api/partner/clients?companyId=${id}`)])
      .then(([g, c]) => setPeople([...g.guests.map((x) => ({ id: `g:${x.uid}`, label: x.name })), ...c.clients.filter((x) => x.onPalmera).map((x) => ({ id: `c:${x.id}`, label: x.name || x.email || x.phone }))]))
      .catch((e) => setError((e as Error).message))
  }, [f.who, people, companyId])
  const set = (p: Partial<typeof EMPTY>) => setF((x) => ({ ...x, ...p }))
  const run = async (b: object) => {
    if (busy) return false
    setBusy(true); setError('')
    try { await adminApi('POST', api, { companyId, ...b }); await load(); return true } catch (e) { setError((e as Error).message); return false } finally { setBusy(false) }
  }
  const create = async () => {
    if (await run({ action: 'create', code: f.code, kind: f.kind, value: Number(f.value), experienceIds: f.where === 'all' ? null : f.exps, optionIds: f.opt === 'all' ? null : f.opts, maxUses: f.maxUses || null, expiresAt: f.expiresAt || null, who: f.who === 'all' ? null : f.people })) { setF(EMPTY); setOpen(false) }
  }
  if (!d) return error ? <p role="alert" style={{ ...sans, color: 'var(--pf-alert)' }}>{error}</p> : <Skeleton height="120px" style={{ borderRadius: '16px', maxWidth: '860px' }} />
  if (closed) return null
  const date = (ms: number) => new Date(ms - 1).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Dakar' })
  const options = d.listings.filter((l) => f.where === 'all' || f.exps.includes(l.id)).flatMap((l) => l.options.map((o) => ({ id: o.id, label: `${l.title} · ${o.name}` })))
  return (
    <section className="pf-glass" style={box}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <Chip tone="gold">{S.soon}</Chip>
        <span style={{ marginLeft: 'auto' }}>{open ? <GhostButton onClick={() => setOpen(false)}>{S.close}</GhostButton> : <PrimaryButton onClick={() => setOpen(true)}>{S.make}</PrimaryButton>}</span>
      </div>
      {d.admin && <SettingRow label="Codes, visible to partners" value={d.live ? 'On' : 'Off'} control={<Switch label="Codes, visible to partners" on={d.live} disabled={busy} onChange={(live) => run({ action: 'settings', live })} />} />}

      {open && (
        <div style={{ marginTop: '10px' }}>
          <SettingRow label={S.code} control={<input aria-label={S.code} value={f.code} maxLength={20} placeholder="LABASE10" onChange={(e) => set({ code: cleanCode(e.target.value) })} style={small} />} />
          <SettingRow label={S.off} control={<span style={{ display: 'flex', gap: '8px' }}>
            <input aria-label={S.off} inputMode="numeric" value={f.value} onChange={(e) => set({ value: e.target.value.replace(/\D/g, '').slice(0, 9) })} style={{ ...small, width: '96px' }} />
            <Segmented label={S.off} value={f.kind} onChange={(kind) => set({ kind })} options={[{ id: 'percent', label: S.pct }, { id: 'amount', label: S.amt }]} /></span>} />
          <SettingRow label={S.where} control={<Segmented label={S.where} value={f.where} onChange={(where) => set({ where, exps: [], opts: [] })} options={[{ id: 'all', label: S.all }, { id: 'some', label: S.some }]} />} />
          {f.where === 'some' && <Picks items={d.listings.map((l) => ({ id: l.id, label: l.title }))} value={f.exps} onChange={(exps) => set({ exps, opts: [] })} />}
          {options.length > 0 && <SettingRow label={S.opts} control={<Segmented label={S.opts} value={f.opt} onChange={(opt) => set({ opt, opts: [] })} options={[{ id: 'all', label: S.allOpts }, { id: 'some', label: S.someOpts }]} />} />}
          {f.opt === 'some' && <Picks items={options} value={f.opts} onChange={(opts) => set({ opts })} />}
          <SettingRow label={S.uses} control={<input aria-label={S.uses} inputMode="numeric" value={f.maxUses} placeholder={S.any} onChange={(e) => set({ maxUses: e.target.value.replace(/\D/g, '').slice(0, 6) })} style={small} />} />
          <SettingRow label={S.until} control={<input aria-label={S.until} type="date" value={f.expiresAt} onChange={(e) => set({ expiresAt: e.target.value })} style={small} />} />
          <SettingRow label={S.who} control={<Segmented label={S.who} value={f.who} onChange={(who) => set({ who, people: [] })} options={[{ id: 'all', label: S.every }, { id: 'some', label: S.chosen }]} />} />
          {f.who === 'some' && people && (people.length ? <Picks items={people} value={f.people} onChange={(p) => set({ people: p })} /> : <p style={{ ...sans, color: 'var(--pf-faint)' }}>{S.none}</p>)}
          <p style={{ margin: '14px 0 6px' }}><PrimaryButton disabled={busy || !CODE_RE.test(f.code) || !Number(f.value)} onClick={create}>{S.create}</PrimaryButton></p>
        </div>
      )}
      {error && <p role="alert" style={{ ...sans, color: 'var(--pf-alert)' }}>{error}</p>}

      {d.codes.map((c) => {
        const ended = c.expiresAt !== null && c.expiresAt <= Date.now(), gone = c.maxUses !== null && c.uses >= c.maxUses
        return (
          <SettingRow key={c.code} label={<span style={{ display: 'inline-flex', gap: '10px', alignItems: 'center' }}><strong>{c.code}</strong>−{c.kind === 'percent' ? `${c.value}%` : formatXOF(c.value)}{(ended || gone) && <Chip>{ended ? S.ended : S.gone}</Chip>}</span>}
            value={[S.used(c.uses, c.maxUses), c.experienceIds && S.lists(c.experienceIds.length), c.optionIds && S.nOpts(c.optionIds.length), c.members !== null && S.people(c.members), c.expiresAt && `${S.to} ${date(c.expiresAt)}`].filter(Boolean).join(' · ')}
            control={<Switch label={c.code} on={c.active} disabled={busy} onChange={(on) => run({ action: on ? 'resume' : 'pause', code: c.code })} />} />
        )
      })}
    </section>
  )
}
