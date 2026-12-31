'use client'
// Admin: amendments to one partner's signed agreement (Jordan, Dec 29 #112).
// Draft it, send it, and countersign once the partner has signed.
import { useCallback, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { adminApi } from '@/lib/admin-client'
import { Chip, GhostButton, PrimaryButton, Segmented, card, fieldLabel, fieldStyle } from '@/components/partner/ui'
import { DangerButton, SectionHeading } from '@/app/admin/ui'
import { AMENDMENT_STATUS, amendmentContent, amendmentSignatures, blocksFromText, textFromBlocks, type Amendment } from '@/lib/amendment-shape'
import type { AgreementLocale } from '@/lib/partner-agreement'
const AgreementDocument = dynamic(() => import('@/components/dashboard/AgreementDocument'), { ssr: false })

type Words = Record<AgreementLocale, string>
interface Form { id: string | null; title: Words; reason: Words; body: Words }
const EMPTY: Form = { id: null, title: { en: '', fr: '' }, reason: { en: '', fr: '' }, body: { en: '', fr: '' } }
const text: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)', margin: 0, lineHeight: 1.5 }
const faint: React.CSSProperties = { ...text, fontSize: '12px', color: 'var(--pf-muted)' }
const buttons: React.CSSProperties = { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '14px' }
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
type Ask = { a: Amendment; action: 'send' | 'send_all' | 'delete' | 'withdraw' | 'countersign' }

export default function AmendmentsPanel({ providerId }: { providerId: string }) {
  const [list, setList] = useState<Amendment[] | null>(null)
  const [partners, setPartners] = useState<string[]>([])
  const [form, setForm] = useState<Form | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [lang, setLang] = useState<AgreementLocale>('en')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const load = useCallback(async () => {
    try { const r = await adminApi<{ amendments: Amendment[]; partners: string[] }>('GET', `/api/admin/amendments?uid=${encodeURIComponent(providerId)}`); setList(r.amendments); setPartners(r.partners); setError('') }
    catch (e) { setError((e as Error).message) }
  }, [providerId])
  useEffect(() => { void load() }, [load])

  const run = async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true); setError(''); setDone('')
    try {
      const r = await adminApi<{ amendment?: Amendment; sent?: string[]; notEmailed?: string[]; failed?: string[] }>('POST', '/api/admin/amendments', body)
      if (r.sent) setDone([`Sent to ${r.sent.length}.`, r.notEmailed?.length ? `No email reached: ${r.notEmailed.join(', ')}.` : '', r.failed?.length ? `Not sent: ${r.failed.join(', ')}. Send to everyone again to retry.` : ''].filter(Boolean).join(' '))
      await load(); setBusy(false); return true
    } catch (e) { setError((e as Error).message); setBusy(false); return false }
  }
  const save = async () => {
    if (!form) return
    const words = { title: form.title, reason: form.reason, body: { en: blocksFromText(form.body.en), fr: blocksFromText(form.body.fr) } }
    if (await run(form.id ? { action: 'update', id: form.id, text: words } : { action: 'create', uid: providerId, text: words })) setForm(null)
  }
  const edit = (a: Amendment) => setForm({ id: a.id, title: a.title, reason: a.reason, body: { en: textFromBlocks(a.body.en), fr: textFromBlocks(a.body.fr) } })
  const field = (key: 'title' | 'reason' | 'body', label: string, rows: number) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 16rem), 1fr))', gap: '0 14px' }}>
      {(['en', 'fr'] as const).map((l) => {
        const props = { id: `am-${key}-${l}`, value: form![key][l], onChange: (e: { target: { value: string } }) => setForm({ ...form!, [key]: { ...form![key], [l]: e.target.value } }) }
        return (
          <div key={l}>
            <label htmlFor={props.id} style={fieldLabel}>{label} · {l.toUpperCase()}</label>
            {rows === 1 ? <input {...props} maxLength={160} style={fieldStyle} /> : <textarea {...props} rows={rows} style={{ ...fieldStyle, resize: 'vertical', lineHeight: 1.5 }} />}
          </div>
        )
      })}
    </div>
  )
  const QUESTION: Record<Ask['action'], (a: Amendment) => string> = {
    send: (a) => `Send to ${a.partnerName}? The text cannot change after that.`,
    send_all: () => `Send to all ${partners.length} partners who signed? ${partners.join(', ')}. The text cannot change after that.`,
    delete: () => 'Delete this draft?',
    withdraw: (a) => `Withdraw it? ${a.partnerName} can no longer sign it.`,
    countersign: () => 'Countersign for Palmera?',
  }
  const YES: Record<Ask['action'], string> = { send: 'Send', send_all: 'Send to everyone', delete: 'Delete', withdraw: 'Withdraw', countersign: 'Countersign' }
  const yes = async () => { if (ask && await run({ action: ask.action, id: ask.a.id })) setAsk(null) }

  return (
    <div style={{ marginBottom: '22px' }}>
      <SectionHeading>Amendments</SectionHeading>
      {list?.map((a) => {
        const s = AMENDMENT_STATUS[a.status], asked = ask?.a.id === a.id ? ask.action : null
        const act = (action: Ask['action']) => () => { setError(''); setAsk({ a, action }) }
        return (
          <div key={a.id} style={{ ...card, marginBottom: '10px' }}>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <p style={{ ...text, fontWeight: 600 }}>No. {a.number} · {a.title.en}</p>
              <Chip tone={s.tone}>{s.en}</Chip>
            </div>
            <p style={{ ...faint, marginTop: '4px' }}>
              {a.countersign ? `${a.countersign.signatoryName} · ${day(a.countersign.executedAt)}` : a.signature ? `${a.signature.typedSignature}, ${a.signature.signatoryRole} · ${day(a.signature.signedAt)}` : a.sentAt ? day(a.sentAt) : day(a.createdAt)}
            </p>
            {a.emailError && a.status === 'sent' && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', marginTop: '6px' }}>The email did not go out: {a.emailError}</p>}
            {asked ? (
              <div style={{ marginTop: '14px' }}>
                <p style={text}>{QUESTION[asked](a)}</p>
                <div style={buttons}>
                  {asked === 'delete' || asked === 'withdraw' ? <DangerButton disabled={busy} onClick={yes}>{YES[asked]}</DangerButton> : <PrimaryButton disabled={busy} onClick={yes}>{busy ? 'Working…' : YES[asked]}</PrimaryButton>}
                  <GhostButton disabled={busy} onClick={() => setAsk(null)}>Cancel</GhostButton>
                </div>
              </div>
            ) : (
              <div style={buttons}>
                {a.status === 'draft' && <><PrimaryButton disabled={busy} onClick={act('send')}>Send</PrimaryButton><GhostButton disabled={busy} onClick={act('send_all')}>Send to everyone who signed</GhostButton><GhostButton disabled={busy} onClick={() => edit(a)}>Edit</GhostButton></>}
                {a.status === 'signed' && <PrimaryButton disabled={busy} onClick={act('countersign')}>Countersign</PrimaryButton>}
                <GhostButton onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? 'Close' : 'Read'}</GhostButton>
                {a.status === 'sent' && <><GhostButton disabled={busy} onClick={() => run({ action: 'email', id: a.id }).then((ok) => ok && setDone('Done.'))}>Email again</GhostButton><GhostButton tone="alert" disabled={busy} onClick={act('withdraw')}>Withdraw</GhostButton></>}
                {a.status === 'draft' && <GhostButton tone="alert" disabled={busy} onClick={act('delete')}>Delete</GhostButton>}
              </div>
            )}
            {open === a.id && (
              <div id="amendment-print" style={{ marginTop: '14px' }}>
                <style>{`@media print {
                  body * { visibility: hidden !important; }
                  #amendment-print, #amendment-print * { visibility: visible !important; }
                  #amendment-print { position: absolute; inset: 0; padding: 1.5rem; background: #fff; }
                  .no-print, .no-print * { display: none !important; }
                  .agreement-doc-scroll { max-height: none !important; overflow: visible !important; }
                }`}</style>
                <div className="no-print" style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '10px' }}>
                  <Segmented label="Language" value={lang} onChange={setLang} options={[{ id: 'en', label: 'EN' }, { id: 'fr', label: 'FR' }]} />
                  <GhostButton onClick={() => window.print()}>Print / Save as PDF</GhostButton>
                </div>
                <AgreementDocument content={amendmentContent(a, lang)} locale={lang} signatures={amendmentSignatures(a, lang)} />
              </div>
            )}
          </div>
        )
      })}
      {form ? (
        <div style={card}>
          {field('title', 'Title', 1)}
          {field('reason', 'Why, for the email', 3)}
          {field('body', 'What changes', 12)}
          <div style={buttons}>
            <PrimaryButton disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save draft'}</PrimaryButton>
            <GhostButton disabled={busy} onClick={() => setForm(null)}>Cancel</GhostButton>
          </div>
        </div>
      ) : list && <GhostButton onClick={() => { setForm(EMPTY); setError('') }}>New amendment</GhostButton>}
      {done && <p role="status" style={{ ...faint, marginTop: '10px' }}>{done}</p>}
      {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', marginTop: '10px' }}>{error}{!list && <> <button onClick={load} style={{ background: 'none', border: 'none', color: 'var(--pf-gold)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>Try again</button></>}</p>}
    </div>
  )
}
