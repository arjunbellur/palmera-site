'use client'
// A business's own client list (Jordan, #70): add a file, choose people,
// invite them by email. Used by the partner page and the admin company page.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { prettyPhone } from '@/lib/contact'
import type { ClientListView, ClientStatus, InviteLimits, QueueResult } from '@/lib/client-lists'
import { Chip, GhostButton, PrimaryButton, SearchInput, Segmented, SettingRow, Skeleton, Switch, fieldLabel, fieldStyle, type Tone } from './ui'

const STR = {
  en: {
    clients: 'Clients', on: 'On Palmera', sent: 'Invited', opened: 'Opened', booked: 'Booked', add: 'Add clients', file: 'Excel or CSV', paste: 'Or paste: name, phone, email', save: 'Add', close: 'Close',
    added: (a: number, d: number, s: number) => [`${a} added`, d && `${d} already there`, s && `${s} without phone or email`].filter(Boolean).join(' · '),
    find: 'Find a client', all: 'Select all', chosen: (n: number) => `${n} selected`, remove: 'Remove', removeAsk: (n: number) => `Remove ${n} from this list?`, more: 'Show more',
    st: { none: '', waiting: 'Waiting', sent: 'Invited', opened: 'Opened', booked: 'Booked', failed: 'Not delivered', stopped: 'Unsubscribed' } as Record<ClientStatus, string>,
    invite: 'Invite', what: 'Listing', by: 'By', soon: 'Soon', lang: 'Language', msg: 'Message', msgEx: 'We are back on the 25th!', agree: 'These clients agreed to hear from us', preview: 'Preview', send: (n: number) => `Send to ${n}`,
    today: 'Left today', off: 'Not open yet', noList: 'No listing to book now', busy: (d: number, t: number) => `${d} of ${t} sent`, done: (n: number) => `${n} sent`, rest: (n: number) => `Send the ${n} waiting`, limit: 'Limit reached for today',
    skip: (r: QueueResult) => [r.already && `${r.already} already invited`, r.stopped && `${r.stopped} unsubscribed`, r.noEmail && `${r.noEmail} without email`].filter(Boolean).join(' · '),
  },
  fr: {
    clients: 'Clients', on: 'Sur Palmera', sent: 'Invités', opened: 'Ont ouvert', booked: 'Ont réservé', add: 'Ajouter des clients', file: 'Excel ou CSV', paste: 'Ou collez : nom, téléphone, e-mail', save: 'Ajouter', close: 'Fermer',
    added: (a: number, d: number, s: number) => [`${a} ajoutés`, d && `${d} déjà présents`, s && `${s} sans téléphone ni e-mail`].filter(Boolean).join(' · '),
    find: 'Chercher un client', all: 'Tout sélectionner', chosen: (n: number) => `Sélection : ${n}`, remove: 'Retirer', removeAsk: (n: number) => `Retirer ${n} de cette liste ?`, more: 'Voir plus',
    st: { none: '', waiting: 'En attente', sent: 'Invité', opened: 'A ouvert', booked: 'A réservé', failed: 'Non reçu', stopped: 'Désabonné' } as Record<ClientStatus, string>,
    invite: 'Inviter', what: 'Annonce', by: 'Par', soon: 'Bientôt', lang: 'Langue', msg: 'Message', msgEx: 'On est de retour le 25 !', agree: 'Ces clients ont accepté de recevoir nos messages', preview: 'Aperçu', send: (n: number) => `Envoyer à ${n}`,
    today: 'Reste aujourd’hui', off: 'Pas encore ouvert', noList: 'Aucune annonce à réserver', busy: (d: number, t: number) => `${d} sur ${t} envoyés`, done: (n: number) => `${n} envoyés`, rest: (n: number) => `Envoyer les ${n} en attente`, limit: 'Limite du jour atteinte',
    skip: (r: QueueResult) => [r.already && `${r.already} déjà invités`, r.stopped && `${r.stopped} désabonnés`, r.noEmail && `${r.noEmail} sans e-mail`].filter(Boolean).join(' · '),
  },
}
const TONE: Partial<Record<ClientStatus, Tone>> = { booked: 'green', opened: 'gold', failed: 'alert' }
const sans: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-text)' }
const faint: React.CSSProperties = { ...sans, fontSize: '12px', color: 'var(--pf-faint)' }
const box: React.CSSProperties = { padding: '16px 20px', borderRadius: '16px', marginBottom: '16px', maxWidth: '860px' }
type View = ClientListView & { settings?: InviteLimits }

const asBase64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(f) })

export default function ClientsPanel({ companyId, locale }: { companyId: string; locale: 'fr' | 'en' }) {
  const S = STR[locale], api = '/api/partner/clients'
  const [v, setV] = useState<View | null>(null)
  const [error, setError] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false), [text, setText] = useState(''), file = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState(''), [show, setShow] = useState(50), [picked, setPicked] = useState<Set<string>>(new Set())
  const [listing, setListing] = useState(''), [lang, setLang] = useState<'fr' | 'en'>(locale), [message, setMessage] = useState(''), [agree, setAgree] = useState(false)
  const [html, setHtml] = useState('')
  const load = useCallback(() => adminApi<View>('GET', `${api}?companyId=${encodeURIComponent(companyId)}`).then(setV), [companyId])
  useEffect(() => { load().catch((e) => setError((e as Error).message)) }, [load])
  const post = <T,>(action: string, b: object = {}) => adminApi<T>('POST', api, { companyId, action, ...b })
  const run = async (f: () => Promise<void>) => { if (busy) return; setBusy(true); setError(''); setNote(''); try { await f() } catch (e) { setError((e as Error).message) } setBusy(false) }

  const found = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (v?.clients ?? []).filter((c) => !s || [c.name, c.email, c.phone].some((x) => x.toLowerCase().includes(s)))
  }, [v, q])
  const canMail = (v?.clients ?? []).filter((c) => picked.has(c.id) && c.email && c.status !== 'stopped').length
  const listingId = listing || v?.listings[0]?.id || ''

  const add = (b: { file?: string; text?: string }) => run(async () => {
    const r = await post<{ added: number; duplicates: number; skipped: number }>('import', b)
    setText(''); setAdding(false); await load(); setNote(S.added(r.added, r.duplicates, r.skipped))
  })
  // A few at a time, so a long list never waits on one request.
  const drain = async (total: number, extra = '') => {
    let sent = 0
    for (;;) {
      const r = await post<{ sent: number; failed: number; left: number; held: string | null }>('send')
      sent += r.sent
      setNote(S.busy(sent, total))
      if (r.held || r.left <= 0) { setNote([S.done(sent), r.held === 'limit' && S.limit, r.held === 'off' && S.off, extra].filter(Boolean).join(' · ')); break }
    }
    await load()
  }
  const invite = () => run(async () => {
    const r = await post<QueueResult>('invite', { experienceId: listingId, clientIds: [...picked], lang, message, consent: agree })
    setPicked(new Set()); setAgree(false); setHtml('')
    if (r.queued) await drain(r.queued, S.skip(r)); else setNote(S.skip(r))
  })
  const settings = (b: object) => run(async () => { await post('settings', b); await load() })

  if (!v) return error ? <p role="alert" style={{ ...faint, color: 'var(--pf-alert)' }}>{error}</p> : <Skeleton height="180px" style={{ borderRadius: '16px', maxWidth: '860px' }} />
  const tiles: [string, number][] = [[S.clients, v.clients.length], [S.on, v.onPalmera], [S.sent, v.sent], [S.opened, v.opened], [S.booked, v.booked]]
  return (
    <>
      <section className="pf-glass" style={box}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '22px', flexWrap: 'wrap' }}>
          {tiles.map(([label, n]) => (
            <div key={label}>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: '24px', fontWeight: 600, color: 'var(--pf-text)' }}>{n}</div>
              <div style={faint}>{label}</div>
            </div>
          ))}
          <span style={{ marginLeft: 'auto' }}>{adding ? <GhostButton onClick={() => setAdding(false)}>{S.close}</GhostButton> : <PrimaryButton onClick={() => setAdding(true)}>{S.add}</PrimaryButton>}</span>
        </div>
        {adding && (
          <div style={{ marginTop: '16px', display: 'grid', gap: '10px' }}>
            <input ref={file} type="file" accept=".xlsx,.csv,.txt,.tsv,text/csv" hidden aria-label={S.file}
              onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) add({ file: await asBase64(f) }) }} />
            <span><GhostButton disabled={busy} onClick={() => file.current?.click()}>{S.file}</GhostButton></span>
            <textarea aria-label={S.paste} placeholder={S.paste} value={text} onChange={(e) => setText(e.target.value)} rows={4} style={{ ...fieldStyle, resize: 'vertical' }} />
            {text.trim() && <span><PrimaryButton disabled={busy} onClick={() => add({ text })}>{S.save}</PrimaryButton></span>}
          </div>
        )}
        {note && <p role="status" style={{ ...faint, color: 'var(--pf-muted)', margin: '12px 0 0' }}>{note}</p>}
        {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '12px 0 0' }}>{error}</p>}
        {v.waiting > 0 && !busy && v.live && v.leftToday > 0 && <p style={{ margin: '12px 0 0' }}><GhostButton onClick={() => run(() => drain(v.waiting))}>{S.rest(v.waiting)}</GhostButton></p>}
      </section>

      {picked.size > 0 && (
        <section className="pf-glass" style={box} aria-label={S.invite}>
          <SettingRow first label={S.chosen(picked.size)} value={v.live ? `${S.today} · ${v.leftToday}` : undefined}
            control={<GhostButton tone="alert" disabled={busy} onClick={() => { if (window.confirm(S.removeAsk(picked.size))) run(async () => { await post('remove', { clientIds: [...picked] }); setPicked(new Set()); await load() }) }}>{S.remove}</GhostButton>} />
          <SettingRow label={S.by} control={<span style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}><Chip tone="gold">Email</Chip><span style={faint}>WhatsApp, SMS</span><Chip>{S.soon}</Chip></span>} />
          {v.listings.length === 0 ? <p style={faint}>{S.noList}</p> : <>
            <SettingRow label={S.what} control={
              <select aria-label={S.what} value={listingId} onChange={(e) => { setListing(e.target.value); setHtml('') }} style={{ ...fieldStyle, width: 'auto', maxWidth: '60%' }}>
                {v.listings.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
              </select>} />
            <SettingRow label={S.lang} control={<Segmented label={S.lang} value={lang} onChange={(l) => { setLang(l); setHtml('') }} options={[{ id: 'fr', label: 'FR' }, { id: 'en', label: 'EN' }]} />} />
            <label style={{ display: 'block' }}><span style={fieldLabel}>{S.msg}</span>
              <textarea value={message} maxLength={240} rows={2} placeholder={S.msgEx} onChange={(e) => { setMessage(e.target.value); setHtml('') }} style={{ ...fieldStyle, resize: 'vertical' }} /></label>
            <label style={{ ...sans, display: 'flex', gap: '10px', alignItems: 'center', padding: '14px 0' }}>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: '18px', height: '18px', accentColor: 'var(--pf-gold-deep)' }} />{S.agree}
            </label>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <GhostButton disabled={busy} onClick={() => run(async () => setHtml((await post<{ html: string }>('preview', { experienceId: listingId, lang, message })).html))}>{S.preview}</GhostButton>
              {v.live ? <PrimaryButton disabled={busy || !agree || canMail === 0} onClick={invite}>{S.send(canMail)}</PrimaryButton> : <Chip>{S.off}</Chip>}
            </div>
            {html && <iframe title={S.preview} sandbox="" srcDoc={html} style={{ width: '100%', height: '520px', border: '1px solid var(--pf-border)', borderRadius: '12px', marginTop: '14px', background: '#F2E8D4' }} />}
          </>}
        </section>
      )}

      {v.clients.length > 0 && (
        <section className="pf-glass" style={box}>
          <div style={{ display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px' }}>
            <SearchInput value={q} onChange={(s) => { setQ(s); setShow(50) }} placeholder={S.find} />
            <label style={{ ...faint, display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input type="checkbox" checked={found.length > 0 && found.every((c) => picked.has(c.id))} onChange={(e) => setPicked((p) => { const n = new Set(p); found.forEach((c) => (e.target.checked ? n.add(c.id) : n.delete(c.id))); return n })} />{S.all}
            </label>
          </div>
          {found.slice(0, show).map((c) => (
            <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '9px 0', borderTop: '1px solid var(--pf-border)', cursor: 'pointer' }}>
              <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n })} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ ...sans, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name || c.email || prettyPhone(c.phone)}</span>
                {c.name && <span style={{ ...faint, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[c.phone && prettyPhone(c.phone), c.email].filter(Boolean).join(' · ')}</span>}
              </span>
              {c.onPalmera && <Chip>{S.on}</Chip>}
              {c.status !== 'none' && <Chip tone={TONE[c.status] ?? 'neutral'}>{S.st[c.status]}</Chip>}
            </label>
          ))}
          {found.length > show && <p style={{ margin: '12px 0 0' }}><GhostButton onClick={() => setShow((n) => n + 200)}>{S.more}</GhostButton></p>}
        </section>
      )}

      {v.settings && (
        <section className="pf-glass" style={{ ...box, paddingTop: '6px', paddingBottom: '6px' }}>
          <SettingRow first label="Invites, every business" value={v.settings.live ? 'On' : 'Off'} control={<Switch label="Invites, every business" on={v.settings.live} disabled={busy} onChange={(live) => settings({ live })} />} />
          <SettingRow label="Emails a day, all businesses" control={<Segmented label="Emails a day, all businesses" value={String(v.settings.perDay)} onChange={(n) => settings({ perDay: Number(n) })} options={['50', '200', '1000'].map((id) => ({ id, label: id }))} />} />
          <SettingRow label="Emails a day, one list" control={<Segmented label="Emails a day, one list" value={String(v.settings.perList)} onChange={(n) => settings({ perList: Number(n) })} options={['50', '200', '500'].map((id) => ({ id, label: id }))} />} />
        </section>
      )}
    </>
  )
}
