'use client'
// Write a push message and follow the ones already asked for. Admin (whole
// app or one city) and partner (their guests or followers) share it.
// (Server side: src/lib/push-requests.ts.)
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { PrimaryButton, GhostButton, Chip, fieldStyle } from '@/components/partner/ui'
import type { PushView, PushStatus, FollowerView } from '@/lib/push-requests'

const STR = {
  en: { title: 'Title', body: 'Message', to: 'To', send: 'Send', sending: 'Sending…', none: 'Nothing sent yet', cancel: 'Cancel', guests: (n: number | null) => `Guests who booked with you${n == null ? '' : ` (${n})`}`, followers: 'Followers', followersN: (n: number | null) => `Followers${n == null ? '' : ` (${n})`}`, noFollowers: 'No followers yet', sent: 'Sent', privateN: (n: number) => `${n} in private mode`, all: 'Every member',
    status: { queued: 'Waiting to go out', sent: 'Sent', failed: 'Failed', cancelled: 'Cancelled' } as Record<PushStatus, string>, reached: (n: number) => `${n} reached` },
  fr: { title: 'Titre', body: 'Message', to: 'À', send: 'Envoyer', sending: 'Envoi…', none: 'Rien d’envoyé pour l’instant', cancel: 'Annuler', guests: (n: number | null) => `Clients ayant réservé chez vous${n == null ? '' : ` (${n})`}`, followers: 'Abonnés', followersN: (n: number | null) => `Abonnés${n == null ? '' : ` (${n})`}`, noFollowers: 'Pas encore d’abonnés', sent: 'Envoyés', privateN: (n: number) => `${n} en mode privé`, all: 'Tous les membres',
    status: { queued: 'En attente d’envoi', sent: 'Envoyé', failed: 'Échec', cancelled: 'Annulé' } as Record<PushStatus, string>, reached: (n: number) => `${n} touchés` },
}
const TONE: Record<PushStatus, 'neutral' | 'gold' | 'green' | 'alert'> = { queued: 'gold', sent: 'green', failed: 'alert', cancelled: 'neutral' }
const f: React.CSSProperties = { ...fieldStyle, minHeight: '40px', padding: '9px 12px', fontSize: '13.5px' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }

export default function PushPanel({ api, companyId = '', cities = [], locale = 'en' }: { api: string; companyId?: string; cities?: { id: string; name: string }[]; locale?: 'fr' | 'en' }) {
  const S = STR[locale]
  const [pushes, setPushes] = useState<PushView[] | null>(null)
  const [guests, setGuests] = useState<number | null>(null)
  const [followers, setFollowers] = useState<number | null>(null)
  const [followerList, setFollowerList] = useState<FollowerView[]>([])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [audience, setAudience] = useState(companyId ? 'guests' : 'all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    adminApi<{ pushes: PushView[]; guests: number | null; followers?: number | null; followerList?: FollowerView[] }>('GET', `${api}?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => { setPushes(r.pushes); setGuests(r.guests); setFollowers(r.followers ?? null); setFollowerList(r.followerList ?? []) }).catch((e) => { setPushes([]); setError((e as Error).message) })
  }, [api, companyId])

  const send = async () => {
    setBusy(true); setError('')
    try {
      const r = await adminApi<{ push: PushView }>('POST', api, { companyId, audience, title, body })
      setPushes((p) => [r.push, ...(p || [])]); setTitle(''); setBody('')
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const cancel = async (id: string) => {
    try { const r = await adminApi<{ push: PushView }>('POST', api, { companyId, action: 'cancel', pushId: id }); setPushes((p) => (p || []).map((x) => (x.id === id ? r.push : x))) }
    catch (e) { setError((e as Error).message) }
  }
  const audienceLabel = (a: string) => a === 'guests' ? S.guests(null) : a === 'followers' ? S.followers : a === 'all' ? S.all : cities.find((c) => `city:${c.id}` === a)?.name || a

  return (
    <div style={{ maxWidth: '720px' }}>
      <div className="pf-glass" style={{ padding: '20px', borderRadius: '16px', marginBottom: '18px' }}>
        {/* The message as the phone shows it: the title, then one or two lines. */}
        <input aria-label={S.title} placeholder={S.title} maxLength={50} value={title} onChange={(e) => setTitle(e.target.value)} style={{ ...f, fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '15px' }} />
        <textarea aria-label={S.body} placeholder={S.body} maxLength={150} value={body} onChange={(e) => setBody(e.target.value)} style={{ ...f, marginTop: '8px', height: '72px', resize: 'none' }} />
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '12px', flexWrap: 'wrap' }}>
          <span style={faint}>{S.to}</span>
          <select aria-label={S.to} value={audience} onChange={(e) => setAudience(e.target.value)} style={{ ...f, width: 'auto', flex: '1 1 12rem' }}>
            {companyId ? (<><option value="guests">{S.guests(guests)}</option><option value="followers">{S.followersN(followers)}</option></>)
              : (<><option value="all">{S.all}</option>{cities.map((c) => <option key={c.id} value={`city:${c.id}`}>{c.name}</option>)}</>)}
          </select>
          <span style={faint}>{body.length}/150</span>
          <PrimaryButton onClick={send} disabled={busy || !title.trim() || !body.trim()}>{busy ? S.sending : S.send}</PrimaryButton>
        </div>
        {error && <p role="alert" style={{ ...faint, color: 'var(--pf-alert)', margin: '12px 0 0' }}>{error}</p>}
      </div>
      {companyId && followers != null && (
        <div className="pf-glass" style={{ padding: '16px 20px', borderRadius: '16px', marginBottom: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
            <span style={{ fontFamily: 'var(--font-display)', fontSize: '26px', fontWeight: 600, color: 'var(--pf-text)' }}>{followers}</span>
            <span style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>{S.followers}</span>
            {followers > followerList.length && followerList.length < 200 && <span style={{ ...faint, marginLeft: 'auto' }}>{S.privateN(followers - followerList.length)}</span>}
          </div>
          {followers === 0 && <p style={{ ...faint, margin: '6px 0 0' }}>{S.noFollowers}</p>}
          {followerList.length > 0 && (
            <div style={{ maxHeight: '13rem', overflowY: 'auto', marginTop: '10px' }}>
              {followerList.map((m, i) => (
                <div key={i} style={{ display: 'flex', gap: '10px', alignItems: 'baseline', padding: '7px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
                  <span style={{ fontFamily: 'var(--font-sans)', fontSize: '13.5px', color: 'var(--pf-text)' }}>{m.name}</span>
                  {m.handle && <span style={faint}>@{m.handle.replace(/^@/, '')}</span>}
                  {m.since && <span style={{ ...faint, marginLeft: 'auto' }}>{new Date(m.since).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {pushes && pushes.length > 0 && companyId && <div style={{ ...faint, margin: '0 0 8px 2px' }}>{S.sent}</div>}
      {pushes && pushes.length === 0 && <p style={faint}>{S.none}</p>}
      {(pushes || []).map((p) => (
        <div key={p.id} className="pf-glass" style={{ padding: '14px 16px', borderRadius: '14px', marginBottom: '8px', display: 'flex', gap: '12px', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: '14px', fontWeight: 600, color: 'var(--pf-text)' }}>{p.title}</div>
            <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-muted)', margin: '2px 0 4px' }}>{p.body}</div>
            <div style={faint}>{audienceLabel(p.audience)}{p.createdAt ? ` · ${new Date(p.createdAt).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' })}` : ''}{p.sentCount != null ? ` · ${S.reached(p.sentCount)}` : ''}</div>
          </div>
          <Chip tone={TONE[p.status]}>{S.status[p.status]}</Chip>
          {p.status === 'queued' && <GhostButton onClick={() => cancel(p.id)}>{S.cancel}</GhostButton>}
        </div>
      ))}
    </div>
  )
}
