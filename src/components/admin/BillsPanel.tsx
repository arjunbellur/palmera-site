'use client'
// A business's bills, on its admin page: the list, and one editor for a new
// bill or a draft. (Server side: src/lib/bills.ts, through /api/admin/bills.)
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { PrimaryButton, GhostButton, Chip, fieldStyle } from '@/components/partner/ui'
import type { BillView, BillStatus } from '@/lib/bills'

type Payer = { id: string; name: string; phone: string }
type Line = { id: string; description: string; unitPrice: string; qty: string; payerId: string }
type Draft = { billId: string | null; title: string; startDate: string; endDate: string; dueDate: string; payers: Payer[]; lines: Line[] }

const fmt = (n: number) => new Intl.NumberFormat('fr-FR').format(n)
const rid = () => Math.random().toString(36).slice(2, 10)
const TONE: Record<BillStatus, 'neutral' | 'gold' | 'green' | 'alert'> = { draft: 'neutral', sent: 'gold', part_paid: 'gold', paid: 'green', cancelled: 'neutral' }
const LABEL: Record<BillStatus, string> = { draft: 'Draft', sent: 'Sent', part_paid: 'Partly paid', paid: 'Paid', cancelled: 'Cancelled' }
const blank = (): Draft => ({ billId: null, title: '', startDate: '', endDate: '', dueDate: '', payers: [{ id: rid(), name: '', phone: '' }], lines: [{ id: rid(), description: '', unitPrice: '', qty: '1', payerId: '' }] })
const fromBill = (b: BillView): Draft => ({ billId: b.id, title: b.title, startDate: b.startDate || '', endDate: b.endDate || '', dueDate: b.dueDate || '',
  payers: b.payers.length ? b.payers : blank().payers,
  lines: b.lines.length ? b.lines.map((l) => ({ id: l.id, description: l.description, unitPrice: String(l.unitPrice), qty: String(l.qty), payerId: l.payerId || '' })) : blank().lines })
const digits = (v: string) => v.replace(/[^0-9]/g, '')
const lineSum = (l: Line) => (parseInt(l.unitPrice, 10) || 0) * (parseInt(l.qty, 10) || 1)

const f: React.CSSProperties = { ...fieldStyle, minHeight: '38px', padding: '8px 11px', fontSize: '13px' }
const cap: React.CSSProperties = { fontFamily: 'var(--font-display)', fontSize: '13px', fontWeight: 600, color: 'var(--pf-text)', margin: '22px 0 10px' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const x: React.CSSProperties = { width: '30px', height: '38px', flexShrink: 0, background: 'transparent', border: 'none', color: 'var(--pf-faint)', fontSize: '17px', cursor: 'pointer' }
const add: React.CSSProperties = { background: 'transparent', border: 'none', padding: '6px 0', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', cursor: 'pointer' }

export default function BillsPanel({ companyId }: { companyId: string }) {
  const [bills, setBills] = useState<BillView[] | null>(null)
  const [canSend, setCanSend] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const load = () => adminApi<{ bills: BillView[]; canSend: boolean }>('GET', `/api/admin/bills?companyId=${encodeURIComponent(companyId)}`)
    .then((r) => { setBills(r.bills); setCanSend(r.canSend) }).catch((e) => { setBills([]); setError((e as Error).message) })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [companyId])

  const put = (b: BillView) => setBills((prev) => [b, ...(prev || []).filter((o) => o.id !== b.id)])
  const payload = (d: Draft) => ({ title: d.title, startDate: d.startDate, endDate: d.endDate, dueDate: d.dueDate,
    payers: d.payers.filter((p) => p.name.trim() || p.phone.trim()),
    lines: d.lines.filter((l) => l.description.trim() || l.unitPrice).map((l) => ({ id: l.id, description: l.description, unitPrice: parseInt(l.unitPrice, 10) || 0, qty: parseInt(l.qty, 10) || 1, payerId: l.payerId || null })) })

  const save = async (thenSend: boolean) => {
    if (!draft) return
    setBusy(thenSend ? 'send' : 'save'); setError('')
    try {
      const r = await adminApi<{ bill: BillView }>('POST', '/api/admin/bills', draft.billId ? { action: 'update', billId: draft.billId, bill: payload(draft) } : { action: 'create', companyId, bill: payload(draft) })
      put(r.bill)
      if (thenSend) { setDraft(fromBill(r.bill)); put((await adminApi<{ bill: BillView }>('POST', '/api/admin/bills', { action: 'send', billId: r.bill.id })).bill) }
      setDraft(null)
    } catch (e) { setError((e as Error).message) }
    setBusy('')
  }
  const act = async (action: 'send' | 'cancel', billId: string) => {
    setBusy(action + billId); setError('')
    try { put((await adminApi<{ bill: BillView }>('POST', '/api/admin/bills', { action, billId })).bill) } catch (e) { setError((e as Error).message) }
    setBusy('')
  }

  if (bills === null) return <p style={faint}>Loading…</p>

  // ── Editor ────────────────────────────────────────────────────────────────
  if (draft) {
    const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
    const setPayer = (i: number, patch: Partial<Payer>) => set({ payers: draft.payers.map((p, k) => (k === i ? { ...p, ...patch } : p)) })
    const setLine = (i: number, patch: Partial<Line>) => set({ lines: draft.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) })
    const named = draft.payers.filter((p) => p.name.trim())
    const total = draft.lines.reduce((s, l) => s + lineSum(l), 0)
    const open = draft.lines.filter((l) => !l.payerId).reduce((s, l) => s + lineSum(l), 0)
    return (
      <div className="pf-glass" style={{ padding: '22px', borderRadius: '16px', maxWidth: '860px' }}>
        <input aria-label="Bill title" placeholder="Bill title, for example New Year stay, 21 guests" value={draft.title} onChange={(e) => set({ title: e.target.value })}
          style={{ ...f, fontFamily: 'var(--font-display)', fontSize: '17px', fontWeight: 600, minHeight: '46px' }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginTop: '10px' }}>
          {([['startDate', 'From'], ['endDate', 'To'], ['dueDate', 'Pay by']] as const).map(([k, label]) => (
            <label key={k} style={{ ...faint, display: 'grid', gap: '5px' }}>{label}
              <input type="date" value={draft[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<Draft>)} style={{ ...f, colorScheme: 'dark' }} />
            </label>
          ))}
        </div>

        <div style={cap}>Who pays</div>
        {draft.payers.map((p, i) => (
          <div key={p.id} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
            <input aria-label={`Person ${i + 1} name`} placeholder="Name" value={p.name} onChange={(e) => setPayer(i, { name: e.target.value })} style={{ ...f, flex: '1 1 0' }} />
            <input aria-label={`Person ${i + 1} phone`} placeholder="+221 77 000 00 00" inputMode="tel" value={p.phone} onChange={(e) => setPayer(i, { phone: e.target.value })} style={{ ...f, flex: '1 1 0' }} />
            <button type="button" aria-label={`Remove person ${i + 1}`} style={x} onClick={() => set({ payers: draft.payers.filter((_, k) => k !== i), lines: draft.lines.map((l) => (l.payerId === p.id ? { ...l, payerId: '' } : l)) })}>×</button>
          </div>
        ))}
        <button type="button" style={add} onClick={() => set({ payers: [...draft.payers, { id: rid(), name: '', phone: '' }] })}>+ Add a person</button>

        <div style={cap}>Lines</div>
        {draft.lines.map((l, i) => (
          <div key={l.id} style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
            <input aria-label={`Line ${i + 1} description`} placeholder="Description" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} style={{ ...f, flex: '3 1 180px' }} />
            <input aria-label={`Line ${i + 1} price`} placeholder="Price" inputMode="numeric" value={l.unitPrice ? fmt(parseInt(l.unitPrice, 10)) : ''} onChange={(e) => setLine(i, { unitPrice: digits(e.target.value) })} style={{ ...f, flex: '1 1 96px', textAlign: 'right' }} />
            <input aria-label={`Line ${i + 1} quantity`} inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: digits(e.target.value) })} style={{ ...f, flex: '0 0 56px', width: '56px', textAlign: 'center' }} />
            <select aria-label={`Line ${i + 1} paid by`} value={l.payerId} onChange={(e) => setLine(i, { payerId: e.target.value })} style={{ ...f, flex: '1 1 130px' }}>
              <option value="">Anyone</option>
              {named.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" aria-label={`Remove line ${i + 1}`} style={x} onClick={() => set({ lines: draft.lines.filter((_, k) => k !== i) })}>×</button>
          </div>
        ))}
        <button type="button" style={add} onClick={() => set({ lines: [...draft.lines, { id: rid(), description: '', unitPrice: '', qty: '1', payerId: '' }] })}>+ Add a line</button>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', alignItems: 'baseline', marginTop: '20px', paddingTop: '16px', borderTop: '1px solid var(--pf-border)' }}>
          <span style={{ fontFamily: 'var(--font-display)', fontSize: '24px', fontWeight: 600, color: 'var(--pf-text)' }}>{fmt(total)} <span style={{ fontSize: '13px', color: 'var(--pf-faint)', fontWeight: 400 }}>XOF</span></span>
          {named.map((p) => { const s = draft.lines.filter((l) => l.payerId === p.id).reduce((t, l) => t + lineSum(l), 0); return s > 0 ? <span key={p.id} style={faint}>{p.name} {fmt(s)}</span> : null })}
          {open > 0 && open < total && <span style={faint}>Anyone {fmt(open)}</span>}
        </div>
        {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '12px 0 0' }}>{error}</p>}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap' }}>
          {canSend && <PrimaryButton onClick={() => save(true)} disabled={!!busy}>{busy === 'send' ? 'Sending…' : 'Send bill'}</PrimaryButton>}
          {canSend ? <GhostButton onClick={() => save(false)} disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save draft'}</GhostButton>
            : <PrimaryButton onClick={() => save(false)} disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save draft'}</PrimaryButton>}
          <GhostButton onClick={() => { setDraft(null); setError('') }} disabled={!!busy}>Cancel</GhostButton>
          {!canSend && <span style={faint}>Sending opens with the next app update.</span>}
        </div>
      </div>
    )
  }

  // ── List ──────────────────────────────────────────────────────────────────
  return (
    <div style={{ maxWidth: '860px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <span style={faint}>{bills.length ? `${bills.length} bill${bills.length > 1 ? 's' : ''}` : 'No bills yet'}</span>
        <PrimaryButton onClick={() => { setError(''); setDraft(blank()) }}>New bill</PrimaryButton>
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
                <span style={faint}>{b.number} · {b.payers.length} paying{b.dueDate ? ` · pay by ${new Date(`${b.dueDate}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</span>
              </span>
              <span style={{ textAlign: 'right' }}>
                <span style={{ display: 'block', fontFamily: 'var(--font-display)', fontSize: '16px', fontWeight: 600, color: 'var(--pf-text)' }}>{fmt(b.total)} <span style={{ ...faint, fontSize: '11px' }}>XOF</span></span>
                {b.status !== 'draft' && b.status !== 'cancelled' && <span style={{ ...faint, color: pct === 100 ? 'var(--pf-success)' : 'var(--pf-faint)' }}>{fmt(b.paidTotal)} paid</span>}
              </span>
              <Chip tone={TONE[b.status]}>{LABEL[b.status]}</Chip>
            </button>
            {b.status !== 'draft' && b.status !== 'cancelled' && <div style={{ height: '3px', background: 'var(--pf-border)' }}><div style={{ width: `${pct}%`, height: '100%', background: 'var(--pf-success)' }} /></div>}
            {isOpen && (
              <div style={{ padding: '4px 18px 18px' }}>
                {b.lines.map((l) => (
                  <div key={l.id} style={{ display: 'flex', gap: '12px', padding: '9px 0', borderTop: '1px solid var(--pf-border)', fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-text)' }}>
                    <span style={{ flex: 1 }}>{l.qty > 1 ? `${l.qty} × ` : ''}{l.description}</span>
                    <span style={{ color: 'var(--pf-faint)' }}>{b.payers.find((p) => p.id === l.payerId)?.name || 'Anyone'}</span>
                    <span style={{ minWidth: '84px', textAlign: 'right' }}>{fmt(l.unitPrice * l.qty)}</span>
                  </div>
                ))}
                <div style={{ display: 'flex', gap: '8px', marginTop: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
                  {b.status === 'draft' && <PrimaryButton onClick={() => { setError(''); setDraft(fromBill(b)) }}>Edit</PrimaryButton>}
                  {b.status === 'draft' && canSend && <GhostButton onClick={() => act('send', b.id)} disabled={!!busy}>{busy === 'send' + b.id ? 'Sending…' : 'Send'}</GhostButton>}
                  {b.status === 'sent' && b.paidTotal === 0 && <GhostButton onClick={() => { setError(''); setDraft(fromBill(b)) }}>Edit</GhostButton>}
                  {(b.status === 'draft' || b.status === 'sent') && b.paidTotal === 0 && <GhostButton tone="alert" onClick={() => act('cancel', b.id)} disabled={!!busy}>{busy === 'cancel' + b.id ? 'Cancelling…' : 'Cancel bill'}</GhostButton>}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
