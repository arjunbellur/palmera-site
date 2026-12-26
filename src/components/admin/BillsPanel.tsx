'use client'
// A business's bills: the list, and one editor for a new bill or a draft.
// Used on the admin business page and on the partner's own dashboard; the
// two differ only in the API they call. (Server side: src/lib/bills.ts.)
import BillLink from './BillLink'
import { getPublishedExperiencesByCompany } from '@/lib/firestore'
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { auth } from '@/lib/firebase'
import { PrimaryButton, GhostButton, Chip, Switch, fieldStyle } from '@/components/partner/ui'
import type { BillView, BillStatus } from '@/lib/bills'

type Payer = { id: string; name: string; phone: string }
type Line = { id: string; description: string; unitPrice: string; qty: string; payerId: string }
type Draft = { experienceId: string; guests: string; inst: { percent: string; dueDate: string }[]; billId: string | null; title: string; startDate: string; endDate: string; dueDate: string; payers: Payer[]; lines: Line[] }

const fmt = (n: number) => new Intl.NumberFormat('fr-FR').format(n)
const rid = () => Math.random().toString(36).slice(2, 10)
const TONE: Record<BillStatus, 'neutral' | 'gold' | 'green' | 'alert'> = { draft: 'neutral', sent: 'gold', part_paid: 'gold', paid: 'green', cancelled: 'neutral' }
const STR = {
  en: { status: { draft: 'Draft', sent: 'Sent', part_paid: 'Partly paid', paid: 'Paid', cancelled: 'Cancelled' } as Record<BillStatus, string>,
    loading: 'Loading…', titlePh: 'Bill title, for example New Year stay, 21 guests', from: 'From', to: 'To', payBy: 'Pay by', who: 'Who pays', name: 'Name', addPerson: '+ Add a person',
    lines: 'Lines', desc: 'Description', price: 'Price', qty: 'Quantity', anyone: 'Anyone', addLine: '+ Add a line', send: 'Send bill', link: 'Payment link', links: 'Payment links', inApp: 'Send in the app', sending: 'Sending…', save: 'Save draft', saving: 'Saving…', cancel: 'Cancel',
    later: 'Sending opens with the next app update.', none: 'No bills yet', count: (n: number) => `${n} bill${n > 1 ? 's' : ''}`, newBill: 'New bill', paying: 'paying', paid: 'paid', edit: 'Edit', sendShort: 'Send',
    cancelBill: 'Cancel bill', cancelling: 'Cancelling…', attach: 'Attach the PDF', attaching: 'Adding…', pdf: 'PDF', removePdf: 'Remove PDF', remove: 'Remove' },
  fr: { status: { draft: 'Brouillon', sent: 'Envoyée', part_paid: 'Payée en partie', paid: 'Payée', cancelled: 'Annulée' } as Record<BillStatus, string>,
    loading: 'Chargement…', titlePh: 'Titre de la facture, ex. Séjour du Nouvel An, 21 personnes', from: 'Du', to: 'Au', payBy: 'À payer avant le', who: 'Qui paie', name: 'Nom', addPerson: '+ Ajouter une personne',
    lines: 'Lignes', desc: 'Description', price: 'Prix', qty: 'Quantité', anyone: 'Tout le monde', addLine: '+ Ajouter une ligne', send: 'Envoyer la facture', link: 'Lien de paiement', links: 'Liens de paiement', inApp: 'Envoyer dans l’app', sending: 'Envoi…', save: 'Enregistrer le brouillon', saving: 'Enregistrement…', cancel: 'Annuler',
    later: 'L’envoi ouvrira avec la prochaine mise à jour de l’app.', none: 'Aucune facture', count: (n: number) => `${n} facture${n > 1 ? 's' : ''}`, newBill: 'Nouvelle facture', paying: 'payeurs', paid: 'payé', edit: 'Modifier', sendShort: 'Envoyer',
    cancelBill: 'Annuler la facture', cancelling: 'Annulation…', attach: 'Joindre le PDF', attaching: 'Ajout…', pdf: 'PDF', removePdf: 'Retirer le PDF', remove: 'Retirer' },
}
const blank = (): Draft => ({ experienceId: '', guests: '1', inst: [], billId: null, title: '', startDate: '', endDate: '', dueDate: '', payers: [{ id: rid(), name: '', phone: '' }], lines: [{ id: rid(), description: '', unitPrice: '', qty: '1', payerId: '' }] })
const fromBill = (b: BillView): Draft => ({ experienceId: b.experienceId || '', guests: String(b.guests), inst: (b.instalments || []).map((r) => ({ percent: String(r.percent), dueDate: r.dueDate || '' })), billId: b.id, title: b.title, startDate: b.startDate || '', endDate: b.endDate || '', dueDate: b.dueDate || '',
  payers: b.payers.length ? b.payers : blank().payers,
  lines: b.lines.length ? b.lines.map((l) => ({ id: l.id, description: l.description, unitPrice: String(l.unitPrice), qty: String(l.qty), payerId: l.payerId || '' })) : blank().lines })
const digits = (v: string) => v.replace(/[^0-9]/g, '')
const lineSum = (l: Line) => (parseInt(l.unitPrice, 10) || 0) * (parseInt(l.qty, 10) || 1)

const f: React.CSSProperties = { ...fieldStyle, minHeight: '38px', padding: '8px 11px', fontSize: '13px' }
const cap: React.CSSProperties = { fontFamily: 'var(--font-display)', fontSize: '13px', fontWeight: 600, color: 'var(--pf-text)', margin: '22px 0 10px' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const x: React.CSSProperties = { width: '30px', height: '38px', flexShrink: 0, background: 'transparent', border: 'none', color: 'var(--pf-faint)', fontSize: '17px', cursor: 'pointer' }
const add: React.CSSProperties = { background: 'transparent', border: 'none', padding: '6px 0', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', cursor: 'pointer' }

export default function BillsPanel({ companyId, api = '/api/admin/bills', locale = 'en', canSwitch = false }: { companyId: string; api?: string; locale?: 'fr' | 'en'; canSwitch?: boolean }) {
  const S = STR[locale]
  const [bills, setBills] = useState<BillView[] | null>(null)
  const [canSend, setCanSend] = useState(false)
  const [webPay, setWebPay] = useState(false)
  const [webMobile, setWebMobile] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const load = () => adminApi<{ bills: BillView[]; canSend: boolean; webPay: boolean; webMobile: boolean }>('GET', `${api}?companyId=${encodeURIComponent(companyId)}`)
    .then((r) => { setBills(r.bills); setCanSend(r.canSend); setWebPay(r.webPay); setWebMobile(r.webMobile) }).catch((e) => { setBills([]); setError((e as Error).message) })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [companyId])

  const put = (b: BillView) => setBills((prev) => [b, ...(prev || []).filter((o) => o.id !== b.id)])
  const [listings, setListings] = useState<{ id: string; title: string; price: number }[]>([])
  useEffect(() => { getPublishedExperiencesByCompany(companyId).then((x) => setListings(x.map((e) => ({ id: e.id!, title: e.title, price: e.price || 0 })).sort((a, b) => a.title.localeCompare(b.title)))).catch(() => {}) }, [companyId])
  const payload = (d: Draft) => ({ experienceId: d.experienceId || null, guests: parseInt(d.guests, 10) || 1, instalments: d.inst.map((r) => ({ percent: parseInt(r.percent, 10) || 0, dueDate: r.dueDate })), title: d.title, startDate: d.startDate, endDate: d.endDate, dueDate: d.dueDate,
    payers: d.payers.filter((p) => p.name.trim() || p.phone.trim()),
    lines: d.lines.filter((l) => l.description.trim() || l.unitPrice).map((l) => ({ id: l.id, description: l.description, unitPrice: parseInt(l.unitPrice, 10) || 0, qty: parseInt(l.qty, 10) || 1, payerId: l.payerId || null })) })

  const save = async (then?: 'send' | 'link') => {
    if (!draft) return
    setBusy(then || 'save'); setError('')
    try {
      const r = await adminApi<{ bill: BillView }>('POST', api, draft.billId ? { action: 'update', billId: draft.billId, bill: payload(draft) } : { action: 'create', companyId, bill: payload(draft) })
      put(r.bill)
      if (then) { setDraft(fromBill(r.bill)); put((await adminApi<{ bill: BillView }>('POST', api, { action: then === 'link' ? 'web_link' : 'send', billId: r.bill.id })).bill) }
      if (then === 'link') setOpen(r.bill.id)
      setDraft(null)
    } catch (e) { setError((e as Error).message) }
    setBusy('')
  }
  const act = async (action: 'send' | 'cancel', billId: string) => {
    setBusy(action + billId); setError('')
    try { put((await adminApi<{ bill: BillView }>('POST', api, { action, billId })).bill) } catch (e) { setError((e as Error).message) }
    setBusy('')
  }

  const attachPdf = async (billId: string, file: File) => {
    setBusy('pdf' + billId); setError('')
    try {
      const body = new FormData(); body.append('billId', billId); body.append('file', file, 'bill.pdf')
      const res = await fetch(api, { method: 'POST', headers: { authorization: `Bearer ${(await auth.currentUser?.getIdToken()) ?? ''}` }, body })
      const j = await res.json().catch(() => null)
      if (!res.ok || !j?.ok) throw new Error(j?.error || (res.status === 413 ? 'That file is too large (4 MB at most).' : 'That did not work. Please try again.'))
      put(j.bill)
    } catch (e) { setError((e as Error).message) }
    setBusy('')
  }
  const removePdf = async (billId: string) => {
    setBusy('pdf' + billId); setError('')
    try { put((await adminApi<{ bill: BillView }>('POST', api, { action: 'remove_pdf', billId })).bill) } catch (e) { setError((e as Error).message) }
    setBusy('')
  }

  if (bills === null) return <p style={faint}>{S.loading}</p>

  // ── Editor ────────────────────────────────────────────────────────────────
  if (draft) {
    // A bill already sent in the app is paid there, and a link is paid in one go.
    const was = bills.find((b) => b.id === draft.billId)
    const linkable = webPay && !draft.inst.length && (!was || was.status === 'draft')
    const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
    const setPayer = (i: number, patch: Partial<Payer>) => set({ payers: draft.payers.map((p, k) => (k === i ? { ...p, ...patch } : p)) })
    const setLine = (i: number, patch: Partial<Line>) => set({ lines: draft.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) })
    const named = draft.payers.filter((p) => p.name.trim())
    const total = draft.lines.reduce((s, l) => s + lineSum(l), 0)
    const pick = (id: string) => { const e = listings.find((x) => x.id === id); set({ experienceId: id, ...(e ? { title: draft.title || e.title, lines: draft.lines.some((l) => l.description || l.unitPrice) ? draft.lines : [{ id: rid(), description: e.title, unitPrice: e.price ? String(e.price) : '', qty: '1', payerId: '' }] } : {}) }) }
    const open = draft.lines.filter((l) => !l.payerId).reduce((s, l) => s + lineSum(l), 0)
    return (
      <div className="pf-glass" style={{ padding: '22px', borderRadius: '16px', maxWidth: '860px' }}>
        {listings.length > 0 && (
          <select aria-label={locale === 'fr' ? 'Expérience' : 'Listing'} value={draft.experienceId} onChange={(e) => pick(e.target.value)} style={{ ...f, marginBottom: '10px' }}>
            <option value="">{locale === 'fr' ? 'Montant libre' : 'Free amount'}</option>{listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
          </select>
        )}
        <input aria-label={S.titlePh} placeholder={S.titlePh} value={draft.title} onChange={(e) => set({ title: e.target.value })}
          style={{ ...f, fontFamily: 'var(--font-display)', fontSize: '17px', fontWeight: 600, minHeight: '46px' }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginTop: '10px' }}>
          {([['startDate', S.from], ['endDate', S.to], ['dueDate', S.payBy]] as const).map(([k, label]) => (
            <label key={k} style={{ ...faint, display: 'grid', gap: '5px' }}>{label}
              <input type="date" value={draft[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<Draft>)} style={{ ...f, colorScheme: 'dark' }} />
            </label>
          ))}
        </div>
        <label style={{ ...faint, display: 'grid', gap: '5px', marginTop: '10px', width: '150px' }}>{locale === 'fr' ? 'Personnes' : 'People'}
          <input inputMode="numeric" value={draft.guests} onChange={(e) => set({ guests: digits(e.target.value).slice(0, 3) })} style={f} />
        </label>
        {/* Payment split: in full, or 2 to 4 payments set by the business. */}
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '12px' }}>
          <span style={faint}>{locale === 'fr' ? 'Paiement' : 'Payment'}</span>
          {[1, 2, 3, 4].map((n) => {
            const on = (draft.inst.length || 1) === n
            return <button key={n} type="button" aria-pressed={on} onClick={() => set({ inst: n === 1 ? [] : Array.from({ length: n }, (_, i) => draft.inst[i] || { percent: String(i === n - 1 ? 100 - Math.floor(100 / n) * (n - 1) : Math.floor(100 / n)), dueDate: '' }).map((r, i, all) => (draft.inst.length === n ? r : { ...r, percent: String(i === all.length - 1 ? 100 - Math.floor(100 / n) * (n - 1) : Math.floor(100 / n)) })) })}
              style={{ ...f, width: 'auto', minHeight: '34px', padding: '0 12px', cursor: 'pointer', borderColor: on ? 'var(--pf-gold)' : 'var(--pf-border)', color: on ? 'var(--pf-gold)' : 'var(--pf-muted)' }}>{n === 1 ? (locale === 'fr' ? 'En une fois' : 'In full') : `${n}×`}</button>
          })}
          {draft.inst.length > 0 && <span style={{ ...faint, color: draft.inst.reduce((t, r) => t + (parseInt(r.percent, 10) || 0), 0) === 100 ? 'var(--pf-success)' : 'var(--pf-alert)' }}>{draft.inst.reduce((t, r) => t + (parseInt(r.percent, 10) || 0), 0)}%</span>}
        </div>
        {draft.inst.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', marginTop: '8px' }}>
            {draft.inst.map((r, i) => (
              <div key={i} style={{ display: 'flex', gap: '6px' }}>
                <input aria-label={`% ${i + 1}`} inputMode="numeric" value={r.percent} onChange={(e) => set({ inst: draft.inst.map((x, n) => (n === i ? { ...x, percent: e.target.value.replace(/[^0-9]/g, '').slice(0, 2) } : x)) })} style={{ ...f, width: '58px', textAlign: 'center' }} />
                <input aria-label={`${S.payBy} ${i + 1}`} type="date" value={r.dueDate} onChange={(e) => set({ inst: draft.inst.map((x, n) => (n === i ? { ...x, dueDate: e.target.value } : x)) })} style={{ ...f, colorScheme: 'dark' }} />
              </div>
            ))}
          </div>
        )}

        <div style={cap}>{S.who}</div>
        {draft.payers.map((p, i) => (
          <div key={p.id} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
            <input aria-label={`${S.name} ${i + 1}`} placeholder={S.name} value={p.name} onChange={(e) => setPayer(i, { name: e.target.value })} style={{ ...f, flex: '1 1 0' }} />
            <input aria-label={`Person ${i + 1} phone`} placeholder="+221 77 000 00 00" inputMode="tel" value={p.phone} onChange={(e) => setPayer(i, { phone: e.target.value })} style={{ ...f, flex: '1 1 0' }} />
            <button type="button" aria-label={`${S.remove} ${i + 1}`} style={x} onClick={() => set({ payers: draft.payers.filter((_, k) => k !== i), lines: draft.lines.map((l) => (l.payerId === p.id ? { ...l, payerId: '' } : l)) })}>×</button>
          </div>
        ))}
        <button type="button" style={add} onClick={() => set({ payers: [...draft.payers, { id: rid(), name: '', phone: '' }] })}>{S.addPerson}</button>

        <div style={cap}>{S.lines}</div>
        {draft.lines.map((l, i) => (
          <div key={l.id} style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
            <input aria-label={`${S.desc} ${i + 1}`} placeholder={S.desc} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} style={{ ...f, flex: '3 1 180px' }} />
            <input aria-label={`${S.price} ${i + 1}`} placeholder={S.price} inputMode="numeric" value={l.unitPrice ? fmt(parseInt(l.unitPrice, 10)) : ''} onChange={(e) => setLine(i, { unitPrice: digits(e.target.value) })} style={{ ...f, flex: '1 1 96px', textAlign: 'right' }} />
            <input aria-label={`${S.qty} ${i + 1}`} inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: digits(e.target.value) })} style={{ ...f, flex: '0 0 56px', width: '56px', textAlign: 'center' }} />
            <select aria-label={`${S.who} ${i + 1}`} value={l.payerId} onChange={(e) => setLine(i, { payerId: e.target.value })} style={{ ...f, flex: '1 1 130px' }}>
              <option value="">{S.anyone}</option>
              {named.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" aria-label={`${S.remove} ${S.lines} ${i + 1}`} style={x} onClick={() => set({ lines: draft.lines.filter((_, k) => k !== i) })}>×</button>
          </div>
        ))}
        <button type="button" style={add} onClick={() => set({ lines: [...draft.lines, { id: rid(), description: '', unitPrice: '', qty: '1', payerId: '' }] })}>{S.addLine}</button>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', alignItems: 'baseline', marginTop: '20px', paddingTop: '16px', borderTop: '1px solid var(--pf-border)' }}>
          <span style={{ fontFamily: 'var(--font-display)', fontSize: '24px', fontWeight: 600, color: 'var(--pf-text)' }}>{fmt(total)} <span style={{ fontSize: '13px', color: 'var(--pf-faint)', fontWeight: 400 }}>XOF</span></span>
          {named.map((p) => { const s = draft.lines.filter((l) => l.payerId === p.id).reduce((t, l) => t + lineSum(l), 0); return s > 0 ? <span key={p.id} style={faint}>{p.name} {fmt(s)}</span> : null })}
          {open > 0 && open < total && <span style={faint}>{S.anyone} {fmt(open)}</span>}
        </div>
        {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '12px 0 0' }}>{error}</p>}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap' }}>
          {linkable && <PrimaryButton onClick={() => save('link')} disabled={!!busy}>{busy === 'link' ? '…' : draft.payers.filter((p) => p.name.trim()).length > 1 ? S.links : S.link}</PrimaryButton>}
          {canSend && was?.web?.state !== 'waiting' && (linkable ? <GhostButton onClick={() => save('send')} disabled={!!busy}>{busy === 'send' ? S.sending : S.inApp}</GhostButton>
            : <PrimaryButton onClick={() => save('send')} disabled={!!busy}>{busy === 'send' ? S.sending : S.send}</PrimaryButton>)}
          {canSend || linkable ? <GhostButton onClick={() => save()} disabled={!!busy}>{busy === 'save' ? S.saving : S.save}</GhostButton>
            : <PrimaryButton onClick={() => save()} disabled={!!busy}>{busy === 'save' ? S.saving : S.save}</PrimaryButton>}
          <GhostButton onClick={() => { setDraft(null); setError('') }} disabled={!!busy}>{S.cancel}</GhostButton>
          {!canSend && <span style={faint}>{S.later}</span>}
        </div>
      </div>
    )
  }

  // ── List ──────────────────────────────────────────────────────────────────
  // The money landed in the bank: Palmera settles the share on the app's server.
  const received = async (payId: string, amount: number) => {
    if (!window.confirm(`Mark ${fmt(amount)} XOF as received? This settles the payer's share and cannot be undone here.`)) return
    setBusy('tr' + payId); setError('')
    try {
      const token = await auth.currentUser?.getIdToken()
      const r = await fetch('https://us-central1-palmera-platform.cloudfunctions.net/confirmBankTransfer', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token ?? ''}` }, body: JSON.stringify({ payId }) })
      if (!r.ok) throw new Error(r.status === 409 ? 'Already settled or cancelled.' : r.status === 404 ? 'That transfer was not found.' : r.status === 401 || r.status === 403 ? 'Only a Palmera admin can do this.' : 'That did not work. Try again.')
      await load()
    } catch (e) { setError((e as Error).message) }
    setBusy('')
  }
  const toggleSending = async (on: boolean) => {
    if (on && !window.confirm('Turn on sending for every business? Only do this once the app shows and collects bills.')) return
    try { const r = await adminApi<{ canSend: boolean }>('POST', api, { action: 'sending', on }); setCanSend(r.canSend) } catch (e) { setError((e as Error).message) }
  }
  return (
    <div style={{ maxWidth: '860px' }}>
      {canSwitch && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 14px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>
          <Switch label="Businesses can send bills" on={canSend} onChange={toggleSending} />Businesses can send bills (all businesses)
        </label>
      )}
      {canSwitch && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 14px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>
          <Switch label="Card payments on the website" on={webPay} onChange={async (on) => { try { setWebPay((await adminApi<{ webPay: boolean }>('POST', api, { action: 'web_pay', on })).webPay) } catch (e) { setError((e as Error).message) } }} />Card payments on the website (pay links and events, all businesses)
        </label>
      )}
      {canSwitch && webPay && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 14px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>
          <Switch label="Wave and Orange Money on the website" on={webMobile} onChange={async (on) => { try { setWebMobile((await adminApi<{ webMobile: boolean }>('POST', api, { action: 'web_mobile', on })).webMobile) } catch (e) { setError((e as Error).message) } }} />Wave and Orange Money on the website (all businesses)
        </label>
      )}
      {canSwitch && <BankForm api={api} />}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <span style={faint}>{bills.length ? S.count(bills.length) : S.none}</span>
        <PrimaryButton onClick={() => { setError(''); setDraft(blank()) }}>{S.newBill}</PrimaryButton>
      </div>
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '0 0 12px' }}>{error}</p>}
      {bills.map((b) => {
        const isOpen = open === b.id
        const pct = b.total > 0 ? Math.min(100, Math.round((b.paidTotal / b.total) * 100)) : 0
        return (
          <div key={b.id} className="pf-glass" style={{ borderRadius: '16px', marginBottom: '10px', overflow: 'hidden' }}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : b.id)}
              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '14px', padding: '16px 18px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontFamily: 'var(--font-display)', fontSize: '15px', fontWeight: 600, color: 'var(--pf-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.title}</span>
                <span style={faint}>{b.number} · {b.payers.length} {S.paying}{b.dueDate ? ` · ${S.payBy.toLowerCase()} ${new Date(`${b.dueDate}T12:00:00`).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' })}` : ''}</span>
              </span>
              <span style={{ textAlign: 'right' }}>
                <span style={{ display: 'block', fontFamily: 'var(--font-display)', fontSize: '16px', fontWeight: 600, color: 'var(--pf-text)' }}>{fmt(b.total)} <span style={{ ...faint, fontSize: '11px' }}>XOF</span></span>
                {b.status !== 'draft' && b.status !== 'cancelled' && <span style={{ ...faint, color: pct === 100 ? 'var(--pf-success)' : 'var(--pf-faint)' }}>{fmt(b.paidTotal)} {S.paid}</span>}
              </span>
              <Chip tone={TONE[b.status]}>{S.status[b.status]}</Chip>
            </button>
            {b.status !== 'draft' && b.status !== 'cancelled' && <div style={{ height: '3px', background: 'var(--pf-border)' }}><div style={{ width: `${pct}%`, height: '100%', background: 'var(--pf-success)' }} /></div>}
            {isOpen && (
              <div style={{ padding: '4px 18px 18px' }}>
                {b.lines.map((l) => (
                  <div key={l.id} style={{ display: 'flex', gap: '12px', padding: '9px 0', borderTop: '1px solid var(--pf-border)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>
                    <span style={{ flex: 1 }}>{l.qty > 1 ? `${l.qty} × ` : ''}{l.description}</span>
                    <span style={{ color: 'var(--pf-faint)' }}>{b.payers.find((p) => p.id === l.payerId)?.name || S.anyone}</span>
                    <span style={{ minWidth: '84px', textAlign: 'right' }}>{fmt(l.unitPrice * l.qty)}</span>
                  </div>
                ))}
                <BillLink bill={b} api={api} locale={locale} on={webPay} onBill={put} onError={setError} />
                {b.instalments && <div style={{ ...faint, padding: '9px 0', borderTop: '1px solid var(--pf-border)' }}>{b.instalments.map((r) => `${r.percent}%${r.dueDate ? ` ${new Date(`${r.dueDate}T12:00:00`).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' })}` : ''}`).join(' · ')}</div>}
                {b.transfers.map((t) => (
                  <div key={t.payId} style={{ display: 'flex', gap: '12px', padding: '9px 0', borderTop: '1px solid var(--pf-border)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>
                    <span style={{ flex: 1 }}>{locale === 'fr' ? 'Virement' : 'Bank transfer'} · {t.reference}</span>
                    <span style={{ color: t.status === 'awaiting_transfer' ? 'var(--pf-gold)' : 'var(--pf-faint)' }}>{t.status === 'awaiting_transfer' ? (locale === 'fr' ? 'En attente' : 'Awaiting') : t.status}</span>
                    {canSwitch && t.status === 'awaiting_transfer' && <GhostButton disabled={!!busy} onClick={() => received(t.payId, t.amountXof)}>{busy === 'tr' + t.payId ? '…' : 'Transfer received'}</GhostButton>}
                    <span style={{ minWidth: '84px', textAlign: 'right' }}>{fmt(t.amountXof)}</span>
                  </div>
                ))}
                <div style={{ display: 'flex', gap: '8px', marginTop: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
                  {b.status === 'draft' && <PrimaryButton onClick={() => { setError(''); setDraft(fromBill(b)) }}>{S.edit}</PrimaryButton>}
                  {b.status === 'draft' && canSend && b.web?.state !== 'waiting' && <GhostButton onClick={() => act('send', b.id)} disabled={!!busy}>{busy === 'send' + b.id ? S.sending : webPay ? S.inApp : S.sendShort}</GhostButton>}
                  {b.status === 'sent' && b.paidTotal === 0 && <GhostButton onClick={() => { setError(''); setDraft(fromBill(b)) }}>{S.edit}</GhostButton>}
                  {(b.status === 'draft' || b.status === 'sent') && b.paidTotal === 0 && <GhostButton tone="alert" onClick={() => act('cancel', b.id)} disabled={!!busy}>{busy === 'cancel' + b.id ? S.cancelling : S.cancelBill}</GhostButton>}
                  {b.pdfUrl && <a href={b.pdfUrl} target="_blank" rel="noreferrer" style={{ ...faint, color: 'var(--pf-gold)', textDecoration: 'none', marginLeft: 'auto' }}>{S.pdf} ↗</a>}
                  {b.status !== 'cancelled' && (b.pdfUrl
                    ? <GhostButton onClick={() => removePdf(b.id)} disabled={!!busy}>{S.removePdf}</GhostButton>
                    : <label style={{ ...faint, color: 'var(--pf-gold)', cursor: 'pointer', marginLeft: 'auto' }}>{busy === 'pdf' + b.id ? S.attaching : S.attach}
                        <input type="file" accept="application/pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) attachPdf(b.id, f) }} /></label>)}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Palmera's bank account for bills paid by transfer (admins only). */
function BankForm({ api }: { api: string }) {
  const [bank, setBank] = useState<Record<string, string> | null>(null)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState('')
  const [transferOn, setTransferOn] = useState(false)
  useEffect(() => { adminApi<{ bank: Record<string, string>; transferOn?: boolean }>('POST', api, { action: 'bank' }).then((r) => { setBank(r.bank); setTransferOn(r.transferOn === true) }).catch(() => setBank({})) }, [api])
  // Off until a transfer works end to end (Jordan, Dec 21 #57).
  const flip = async () => { try { setTransferOn((await adminApi<{ transferOn: boolean }>('POST', api, { action: 'bank', transferOn: !transferOn })).transferOn) } catch (e) { setState((e as Error).message) } }
  if (!bank) return null
  const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
  const f: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '10px', border: '1px solid var(--pf-border)', background: 'transparent', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '13px' }
  const save = async () => { setState('…'); try { setBank((await adminApi<{ bank: Record<string, string> }>('POST', api, { action: 'bank', bank })).bank); setState('Saved') } catch (e) { setState((e as Error).message) } }
  const set = !!(bank.iban || bank.rib)
  return (
    <div className="pf-glass" style={{ borderRadius: '16px', padding: '12px 18px', margin: '0 0 14px' }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ display: 'flex', width: '100%', justifyContent: 'space-between', background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>
        <span>Bank account for transfers</span><span style={{ color: set ? 'var(--pf-success)' : 'var(--pf-alert)' }}>{set ? bank.bankName || 'Set' : 'Missing'}</span>
      </button>
      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }}>
        <input type="checkbox" checked={transferOn} onChange={flip} style={{ accentColor: 'var(--pf-gold)' }} />Payers can choose bank transfer
      </label>
      {open && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px', marginTop: '12px' }}>
          {([['accountName', 'Account name'], ['bankName', 'Bank'], ['iban', 'IBAN'], ['rib', 'RIB'], ['swift', 'SWIFT'], ['note', 'Note to the payer']] as const).map(([k, label]) => (
            <label key={k} style={{ ...faint, display: 'grid', gap: '4px' }}>{label}<input style={f} value={bank[k] || ''} onChange={(e) => setBank({ ...bank, [k]: e.target.value })} /></label>
          ))}
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}><PrimaryButton onClick={save}>Save</PrimaryButton><span style={faint}>{state}</span></div>
        </div>
      )}
    </div>
  )
}
