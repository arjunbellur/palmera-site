'use client'
// Write a push message and follow the ones already asked for. Admin (whole
// app or one city) and partner (their guests or followers) share it.
// (Server side: src/lib/push-requests.ts.)
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { PrimaryButton, GhostButton, Chip, Switch, fieldStyle } from '@/components/partner/ui'
import type { PushView, PushStatus, FollowerView } from '@/lib/push-requests'
import { INTEREST_CATEGORIES, INTEREST_SOURCES, readInterest, type InterestCategory, type InterestSource } from '@/lib/push-interest-shape'

const STR = {
  en: { title: 'Title', body: 'Message', to: 'To', send: 'Send', sending: 'Sending…', none: 'Nothing sent yet', cancel: 'Cancel', guests: (n: number | null) => `Guests who booked with you${n == null ? '' : ` (${n})`}`, followers: 'Followers', followersN: (n: number | null) => `Followers${n == null ? '' : ` (${n})`}`, noFollowers: 'No followers yet', sent: 'Sent', privateN: (n: number) => `${n} in private mode`, all: 'Every member',
    status: { queued: 'Waiting to go out', scheduled: 'Scheduled', sent: 'Sent', failed: 'Failed', cancelled: 'Cancelled' } as Record<PushStatus, string>, event: 'Guests of an event', when: 'Send at', now: 'Now', schedule: 'Schedule', reached: (n: number) => `${n} reached`, twice: 'Some of these people already got this', again: 'Send again' },
  fr: { title: 'Titre', body: 'Message', to: 'À', send: 'Envoyer', sending: 'Envoi…', none: 'Rien d’envoyé pour l’instant', cancel: 'Annuler', guests: (n: number | null) => `Clients ayant réservé chez vous${n == null ? '' : ` (${n})`}`, followers: 'Abonnés', followersN: (n: number | null) => `Abonnés${n == null ? '' : ` (${n})`}`, noFollowers: 'Pas encore d’abonnés', sent: 'Envoyés', privateN: (n: number) => `${n} en mode privé`, all: 'Tous les membres',
    status: { queued: 'En attente d’envoi', scheduled: 'Programmé', sent: 'Envoyé', failed: 'Échec', cancelled: 'Annulé' } as Record<PushStatus, string>, event: 'Participants d’un événement', when: 'Envoyer le', now: 'Maintenant', schedule: 'Programmer', reached: (n: number) => `${n} touchés`, twice: 'Certaines de ces personnes l’ont déjà reçu', again: 'Envoyer à nouveau' },
}
const TONE: Record<PushStatus, 'neutral' | 'gold' | 'green' | 'alert'> = { queued: 'gold', scheduled: 'gold', sent: 'green', failed: 'alert', cancelled: 'neutral' }
const f: React.CSSProperties = { ...fieldStyle, minHeight: '40px', padding: '9px 12px', fontSize: '13.5px' }
const faint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }

interface Template { id: string; emoji: string; label: string; hour: number; fr: { title: string; body: string }; en: { title: string; body: string } }
const TEMPLATES: Template[] = [
  { id: 'nightlife', emoji: '🌙', label: 'Nightlife', hour: 18,
    fr: { title: '🌙 On sort ce soir ?', body: '{place} vous attend ce soir. Réservez votre place sur Palmera avant que ce soit complet. 🍸' },
    en: { title: '🌙 Going out tonight?', body: '{place} is on tonight. Book your spot on Palmera before it fills up. 🍸' } },
  { id: 'dining', emoji: '🍽️', label: 'Dining', hour: 17,
    fr: { title: '🍽️ Une table ce soir ?', body: 'Réservez chez {place} en quelques secondes sur Palmera. 🥂' },
    en: { title: '🍽️ Table for tonight?', body: 'Book {place} in a few seconds on Palmera. 🥂' } },
  { id: 'brunch', emoji: '🥂', label: 'Brunch', hour: 9,
    fr: { title: '🥂 Brunch ce week-end ?', body: 'Les tables de {place} partent vite. Réservez la vôtre sur Palmera. ☀️' },
    en: { title: '🥂 Brunch this weekend?', body: 'Tables at {place} go fast. Book yours on Palmera. ☀️' } },
  { id: 'wellness', emoji: '🧘', label: 'Wellness', hour: 11,
    fr: { title: '🧘 Un moment pour vous', body: 'Prenez du temps pour vous chez {place}. Réservez votre séance sur Palmera. 🌿' },
    en: { title: '🧘 Time for yourself', body: 'Take a moment at {place}. Book your session on Palmera. 🌿' } },
  { id: 'beach', emoji: '🏖️', label: 'Beach', hour: 10,
    fr: { title: '🏖️ Direction la plage', body: 'Soleil, transat et bonne ambiance chez {place}. Réservez sur Palmera. 🌊' },
    en: { title: '🏖️ Beach day', body: 'Sun, a lounger and a good crowd at {place}. Book on Palmera. 🌊' } },
  { id: 'boat', emoji: '⛵', label: 'Boat', hour: 10,
    fr: { title: '⛵ Une sortie en mer ?', body: 'Prenez le large avec {place}. Réservez votre sortie sur Palmera. 🌅' },
    en: { title: '⛵ Out on the water?', body: 'Head out with {place}. Book your trip on Palmera. 🌅' } },
]

export default function PushPanel({ api, companyId = '', cities = [], events = [], locale = 'en', canSwitch = false, templates = false, companyName = '' }: { templates?: boolean; companyName?: string; api: string; companyId?: string; cities?: { id: string; name: string }[]; events?: { id: string; title: string }[]; locale?: 'fr' | 'en'; canSwitch?: boolean }) {
  const S = STR[locale]
  const [pushes, setPushes] = useState<PushView[] | null>(null)
  const [guests, setGuests] = useState<number | null>(null)
  const [followers, setFollowers] = useState<number | null>(null)
  const [followerList, setFollowerList] = useState<FollowerView[]>([])
  // One text per language; each member gets the one their app is set to.
  const [words, setWords] = useState({ fr: { title: '', body: '' }, en: { title: '', body: '' } })
  const LANGS = locale === 'fr' ? (['fr', 'en'] as const) : (['en', 'fr'] as const)
  const full = (l: 'fr' | 'en') => !!words[l].title.trim() && !!words[l].body.trim(), empty = (l: 'fr' | 'en') => !words[l].title.trim() && !words[l].body.trim()
  const wordsOk = (full('fr') || full('en')) && LANGS.every((l) => full(l) || empty(l))
  const [audience, setAudience] = useState(companyId ? 'guests' : 'all')
  const [busy, setBusy] = useState(false)
  // Scheduling and per-event messages: shown once the app's server sends them.
  const [scheduling, setScheduling] = useState(false)
  const [eventId, setEventId] = useState('')
  const [sendAt, setSendAt] = useState('')
  const [error, setError] = useState('')
  // A push some of these people already got: named, and sent only on a second yes.
  const [repeat, setRepeat] = useState<{ title: string; audience: string; at: string; reached: number | null } | null>(null)
  // Palmera only: members by what they like. The size is shown before sending;
  // sending opens once the app's server takes this audience.
  const [interests, setInterests] = useState(false)
  const [cats, setCats] = useState<InterestCategory[]>([]), [sources, setSources] = useState<InterestSource[]>(['picked']), [city, setCity] = useState('')
  const [counted, setCounted] = useState<{ key: string; size: number | null } | null>(null)
  const interest = audience === 'interest' ? readInterest({ categories: cats, sources, city: city || null }) : null
  const sizeKey = companyId || audience === 'event' || (audience === 'interest' && !interest) ? '' : JSON.stringify({ audience, interest })
  const size = counted && counted.key === sizeKey ? counted.size : null
  useEffect(() => {
    if (!sizeKey) return
    let on = true
    const t = setTimeout(() => { adminApi<{ size: number | null }>('POST', api, { action: 'size', ...JSON.parse(sizeKey) }).then((r) => { if (on) setCounted({ key: sizeKey, size: r.size }) }).catch(() => {}) }, 250)
    return () => { on = false; clearTimeout(t) }
  }, [api, sizeKey])

  useEffect(() => {
    adminApi<{ pushes: PushView[]; guests: number | null; followers?: number | null; followerList?: FollowerView[]; scheduling?: boolean; interests?: boolean }>('GET', `${api}?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => { setPushes(r.pushes); setGuests(r.guests); setFollowers(r.followers ?? null); setFollowerList(r.followerList ?? []); setScheduling(!!r.scheduling); setInterests(!!r.interests) }).catch((e) => { setPushes([]); setError((e as Error).message) })
  }, [api, companyId])

  const send = async (again = false) => {
    setBusy(true); setError(''); setRepeat(null)
    try {
      const r = await adminApi<{ push: PushView }>('POST', api, { companyId, audience, titleEn: words.en.title, bodyEn: words.en.body, titleFr: words.fr.title, bodyFr: words.fr.body, ...(audience === 'event' ? { experienceId: eventId } : {}), ...(interest ? { interest } : {}), ...(sendAt ? { sendAt: new Date(sendAt).toISOString() } : {}), ...(again ? { again: true } : {}) })
      setPushes((p) => [r.push, ...(p || [])]); setWords({ fr: { title: '', body: '' }, en: { title: '', body: '' } }); setSendAt('')
    } catch (e) { const twice = (e as { data?: { repeat?: typeof repeat } }).data?.repeat; if (twice) setRepeat(twice); else setError((e as Error).message) }
    setBusy(false)
  }
  const cancel = async (id: string) => {
    try { const r = await adminApi<{ push: PushView }>('POST', api, { companyId, action: 'cancel', pushId: id }); setPushes((p) => (p || []).map((x) => (x.id === id ? r.push : x))) }
    catch (e) { setError((e as Error).message) }
  }
  const audienceLabel = (a: string) => a === 'event' ? S.event : a === 'guests' ? S.guests(null) : a === 'followers' ? S.followers : a === 'all' ? S.all : cities.find((c) => `city:${c.id}` === a)?.name || a

  // Palmera's campaign starters by type of place. The text stays editable;
  // the time is only suggested (evening for nightlife, morning for brunch).
  const applyTemplate = (t: Template) => {
    const place = companyName || "Palmera"
    const fill = (l: 'fr' | 'en') => ({ title: t[l].title.replace('{place}', place).slice(0, 50), body: t[l].body.replace('{place}', place).slice(0, 150) })
    setWords({ fr: fill('fr'), en: fill('en') })
    if (scheduling) {
      const d = new Date(); d.setHours(t.hour, 0, 0, 0)
      if (d.getTime() < Date.now() + 5 * 60_000) d.setDate(d.getDate() + 1)
      const pad = (n: number) => String(n).padStart(2, '0')
      setSendAt(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`)
    }
  }

  const toggleScheduling = async (on: boolean) => {
    setScheduling(on); setError('')
    try { const r = await adminApi<{ scheduling: boolean }>('POST', api, { action: 'scheduling', on }); setScheduling(r.scheduling); if (!r.scheduling && audience === 'event') setAudience(companyId ? 'guests' : 'all'); if (!r.scheduling) setSendAt('') }
    catch (e) { setScheduling(!on); setError((e as Error).message) }
  }
  return (
    <div style={{ maxWidth: '720px' }}>
      {canSwitch && pushes && (
        <label style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 14px', fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)' }}>
          <Switch label="Scheduled and event messages" on={scheduling} onChange={toggleScheduling} />Scheduled and event messages
        </label>
      )}
      <div className="pf-glass" style={{ padding: '20px', borderRadius: '16px', marginBottom: '18px' }}>
        {templates && (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '12px' }}>
            {TEMPLATES.map((t) => (
              <button key={t.id} type="button" onClick={() => applyTemplate(t)}
                style={{ ...faint, padding: '5px 10px', borderRadius: '999px', border: '1px solid var(--pf-border)', background: 'transparent', cursor: 'pointer', color: 'var(--pf-text)' }}>{t.emoji} {t.label}</button>
            ))}
          </div>
        )}
        {/* The message as the phone shows it: the title, then one or two lines. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 16rem), 1fr))', gap: '14px' }}>
          {LANGS.map((l) => { const name = l === 'fr' ? 'Français' : 'English', w = words[l], set = (p: Partial<typeof w>) => setWords((c) => ({ ...c, [l]: { ...c[l], ...p } })); return (
            <div key={l}>
              <div style={{ ...faint, display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}><span>{name}</span><span>{w.body.length}/150</span></div>
              <input aria-label={`${S.title} · ${name}`} lang={l} placeholder={S.title} maxLength={50} value={w.title} onChange={(e) => set({ title: e.target.value })} style={{ ...f, fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '15px' }} />
              <textarea aria-label={`${S.body} · ${name}`} lang={l} placeholder={S.body} maxLength={150} value={w.body} onChange={(e) => set({ body: e.target.value })} style={{ ...f, marginTop: '8px', height: '88px', resize: 'none' }} />
            </div>) })}
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginTop: '12px', flexWrap: 'wrap' }}>
          <span style={faint}>{S.to}</span>
          <select aria-label={S.to} value={audience} onChange={(e) => setAudience(e.target.value)} style={{ ...f, width: 'auto', flex: '1 1 12rem' }}>
            {companyId ? (<><option value="guests">{S.guests(guests)}</option><option value="followers">{S.followersN(followers)}</option></>)
              : (<><option value="all">{S.all}</option>{cities.map((c) => <option key={c.id} value={`city:${c.id}`}>{c.name}</option>)}<option value="interest">By interest</option></>)}
            {scheduling && events.length > 0 && <option value="event">{S.event}</option>}
          </select>
          {audience === 'event' && (
            <select aria-label={S.event} value={eventId} onChange={(e) => setEventId(e.target.value)} style={{ ...f, width: 'auto', flex: '1 1 12rem' }}>
              <option value="">…</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
            </select>
          )}
          {size != null && <span aria-live="polite" style={{ ...faint, color: 'var(--pf-text)', fontVariantNumeric: 'tabular-nums' }}>{size} member{size === 1 ? '' : 's'}</span>}
          {audience === 'interest' && (
            <div style={{ flex: '1 1 100%', display: 'grid', gap: '10px' }}>
              {([['Category', INTEREST_CATEGORIES, cats, setCats], ['Matched by', INTEREST_SOURCES, sources, setSources]] as const).map(([label, all, on, set]) => (
                <div key={label} role="group" aria-label={label} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ ...faint, minWidth: '5rem' }}>{label}</span>
                  {all.map((c) => { const has = (on as string[]).includes(c.id); return (
                    <button key={c.id} type="button" aria-pressed={has} onClick={() => (set as (f: (l: string[]) => string[]) => void)((l) => (l.includes(c.id) ? l.filter((x) => x !== c.id) : [...l, c.id]))}
                      style={{ ...faint, padding: '6px 11px', borderRadius: '999px', cursor: 'pointer', border: `1px solid ${has ? 'var(--pf-gold)' : 'var(--pf-border)'}`, background: has ? 'var(--pf-gold-soft)' : 'transparent', color: 'var(--pf-text)' }}>{c.en}</button>) })}
                </div>
              ))}
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <span style={{ ...faint, minWidth: '5rem' }}>City</span>
                <select aria-label="City" value={city} onChange={(e) => setCity(e.target.value)} style={{ ...f, width: 'auto' }}>
                  <option value="">Any city</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>
          )}
          {scheduling && (
            <label style={{ ...faint, display: 'flex', alignItems: 'center', gap: '6px' }}>{S.when}
              <input type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} style={{ ...f, width: 'auto', colorScheme: 'dark' }} />
            </label>
          )}
          {audience === 'interest' && !interests ? <Chip>Sending opens with the next app server update</Chip> : <PrimaryButton onClick={() => send()} disabled={busy || !wordsOk || (audience === 'event' && !eventId) || (audience === 'interest' && !size)}>{busy ? S.sending : sendAt ? S.schedule : S.send}</PrimaryButton>}
        </div>
        {repeat && (
          <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--pf-border)' }}>
            <div style={{ flex: '1 1 16rem', minWidth: 0 }}>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: '13.5px', fontWeight: 600, color: 'var(--pf-alert)' }}>{S.twice}</div>
              <div style={faint}>{[repeat.title, audienceLabel(repeat.audience), new Date(repeat.at).toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), repeat.reached == null ? '' : S.reached(repeat.reached)].filter(Boolean).join(' · ')}</div>
            </div>
            <GhostButton onClick={() => setRepeat(null)}>{S.cancel}</GhostButton>
            <PrimaryButton onClick={() => send(true)} disabled={busy}>{S.again}</PrimaryButton>
          </div>
        )}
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
            {p.en && <div style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-muted)', margin: '2px 0 4px' }}><strong style={{ fontWeight: 600 }}>{p.en.title}</strong> · {p.en.body}</div>}
            <div style={faint}>{p.audienceText || audienceLabel(p.audience)}{p.createdAt ? ` · ${new Date(p.createdAt).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' })}` : ''}{p.experienceTitle ? ` · ${p.experienceTitle}` : ''}{p.sendAt && p.status === 'scheduled' ? ` · ${new Date(p.sendAt).toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}{p.sentCount != null ? ` · ${S.reached(p.sentCount)}` : ''}</div>
          </div>
          <Chip tone={TONE[p.status]}>{S.status[p.status]}</Chip>
          {(p.status === 'queued' || p.status === 'scheduled') && <GhostButton onClick={() => cancel(p.id)}>{S.cancel}</GhostButton>}
        </div>
      ))}
    </div>
  )
}
