'use client'
// Partner intake form: the short form a business fills in itself before
// Palmera builds its listings (Eric, Dec 4). No login. The link Palmera
// sends carries a token; everything is saved through /api/intake/<token>.
// French first, English one tap away. Built for a phone.
import { use, useEffect, useId, useRef, useState } from 'react'
import { errorFr, shownError } from '@/lib/api-errors-fr'
import type { IntakeAnswers, IntakeView, IntakeUnit } from '@/lib/partner-intake'

const STR = {
  fr: {
    hello: 'Bienvenue', intro: 'Quelques questions pour préparer vos annonces sur Palmera. Comptez environ cinq minutes. Vos réponses s’enregistrent toutes seules.',
    loading: 'Chargement…', gone: 'Ce lien ne fonctionne plus',
    s1: 'WhatsApp pour les réservations', s1h: 'Le numéro sur lequel vous voulez recevoir les demandes des clients.', s1ph: '+221 77 000 00 00',
    s2: 'Ce que vous proposez et vos prix', s2h: 'Une ligne par offre : une chambre, une table, une sortie en bateau, une location…',
    name: 'Nom de l’offre', namePh: 'ex. Chambre double, Sortie en mer 3 h', price: 'Prix (FCFA)', unit: 'Prix par',
    units: { person: 'personne', group: 'groupe', night: 'nuit', hour: 'heure', request: 'sur demande' } as Record<IntakeUnit, string>,
    addOffer: '+ Ajouter une offre', remove: 'Retirer',
    s3: 'Si vous hébergez des clients', s3h: 'Laissez vide si cela ne vous concerne pas.', checkIn: 'Arrivée à partir de', checkOut: 'Départ avant',
    extra: 'Personnes en plus, par nuit', who: 'Qui', whoPh: 'ex. 13 ans et plus, 4 à 12 ans', addExtra: '+ Ajouter un tarif',
    s4: 'Annulation', s4h: 'Jusqu’à quand un client peut-il annuler et être remboursé ?',
    tiers: { flexible: 'Jusqu’à 24 heures avant', moderate: 'Jusqu’à 48 heures avant', strict: 'Jusqu’à 3 jours avant', firm: 'Jusqu’à 5 jours avant', week: 'Jusqu’à 7 jours avant', two_weeks: 'Jusqu’à 14 jours avant', month: 'Jusqu’à 30 jours avant', non_refundable: 'Jamais : non remboursable' } as Record<string, string>,
    note: 'Une précision ? (facultatif)', notePh: 'ex. Les tables ne sont remboursées que si le service n’est pas assuré.',
    s5: 'Logo et photos', s5h: 'Votre logo, puis vos meilleures photos : le lieu, les chambres, les plats, l’ambiance. Vous pouvez en choisir plusieurs à la fois.',
    logo: 'Logo', addLogo: 'Choisir le logo', changeLogo: 'Changer le logo', photos: 'Photos', addPhotos: 'Ajouter des photos', sending: 'Envoi de', of: 'sur',
    s6: 'Autre chose à nous dire ?', s6ph: 'Horaires, jours de fermeture, âge minimum, tout ce qui peut nous aider.',
    send: 'Envoyer à Palmera', sendingForm: 'Envoi…', saved: 'Enregistré', saving: 'Enregistrement…', notSaved: 'Non enregistré. Vérifiez votre connexion.',
    sentTitle: 'Bien reçu, merci.', sentBody: 'Palmera prépare vos annonces et revient vers vous. Vous pouvez encore modifier vos réponses ici : elles s’enregistrent toutes seules.',
    photoFail: 'Une photo n’a pas pu être ajoutée.',
  },
  en: {
    hello: 'Welcome', intro: 'A few questions so we can set up your listings on Palmera. It takes about five minutes. Your answers save by themselves.',
    loading: 'Loading…', gone: 'This link no longer works',
    s1: 'WhatsApp for bookings', s1h: 'The number you want guests’ requests to reach.', s1ph: '+221 77 000 00 00',
    s2: 'What you offer and your prices', s2h: 'One line per offer: a room, a table, a boat trip, a rental…',
    name: 'Name of the offer', namePh: 'e.g. Double room, 3-hour boat trip', price: 'Price (FCFA)', unit: 'Price per',
    units: { person: 'person', group: 'group', night: 'night', hour: 'hour', request: 'on request' } as Record<IntakeUnit, string>,
    addOffer: '+ Add an offer', remove: 'Remove',
    s3: 'If guests stay overnight', s3h: 'Leave this empty if it does not apply to you.', checkIn: 'Check-in from', checkOut: 'Check-out by',
    extra: 'Extra guests, per night', who: 'Who', whoPh: 'e.g. Ages 13 and over, ages 4 to 12', addExtra: '+ Add a rate',
    s4: 'Cancellation', s4h: 'Until when can a guest cancel and get their money back?',
    tiers: { flexible: 'Up to 24 hours before', moderate: 'Up to 48 hours before', strict: 'Up to 3 days before', firm: 'Up to 5 days before', week: 'Up to 7 days before', two_weeks: 'Up to 14 days before', month: 'Up to 30 days before', non_refundable: 'Never: non-refundable' } as Record<string, string>,
    note: 'Anything to add? (optional)', notePh: 'e.g. Tables are refunded only if the service falls short.',
    s5: 'Logo and photos', s5h: 'Your logo, then your best photos: the place, rooms, dishes, the atmosphere. You can pick several at once.',
    logo: 'Logo', addLogo: 'Choose the logo', changeLogo: 'Change the logo', photos: 'Photos', addPhotos: 'Add photos', sending: 'Sending', of: 'of',
    s6: 'Anything else we should know?', s6ph: 'Opening hours, closed days, minimum age, anything that helps.',
    send: 'Send to Palmera', sendingForm: 'Sending…', saved: 'Saved', saving: 'Saving…', notSaved: 'Not saved. Check your connection.',
    sentTitle: 'Received, thank you.', sentBody: 'Palmera is preparing your listings and will come back to you. You can still change your answers here: they save by themselves.',
    photoFail: 'One photo could not be added.',
  },
}
const TIERS = ['flexible', 'moderate', 'strict', 'firm', 'week', 'two_weeks', 'month', 'non_refundable'] as const
const UNITS: IntakeUnit[] = ['person', 'group', 'night', 'hour', 'request']

const field: React.CSSProperties = { width: '100%', minHeight: '44px', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--pf-border-strong)', background: 'var(--pf-bg)', color: 'var(--pf-text)', fontFamily: 'var(--font-sans)', fontSize: '16px', boxSizing: 'border-box' }
const label: React.CSSProperties = { display: 'block', fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-muted)', margin: '0 0 6px' }
const hint: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-muted)', lineHeight: 1.5, margin: '0 0 14px' }
const section: React.CSSProperties = { padding: '18px', borderRadius: '16px', margin: '0 0 14px' }
const h2: React.CSSProperties = { fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '1.125rem', fontWeight: 500, letterSpacing: '0.02em', margin: '0 0 6px' }
const ghost: React.CSSProperties = { minHeight: '44px', padding: '10px 14px', borderRadius: '10px', border: '1px solid var(--pf-border-strong)', background: 'transparent', color: 'var(--pf-gold)', fontFamily: 'var(--font-sans)', fontSize: '14px', cursor: 'pointer' }
const quiet: React.CSSProperties = { minHeight: '44px', padding: '8px 4px', background: 'transparent', border: 'none', color: 'var(--pf-muted)', fontFamily: 'var(--font-sans)', fontSize: '13px', textDecoration: 'underline', cursor: 'pointer' }

/** Phone photos are 5 to 12 MB. Shrink to a 1920 px JPEG before sending. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82))
    return blob ?? file
  } catch { return file }
}

function Text({ label: l, value, onChange, placeholder, type = 'text', inputMode }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; inputMode?: 'numeric' | 'tel' }) {
  const id = useId()
  return <div><label htmlFor={id} style={label}>{l}</label><input id={id} type={type} inputMode={inputMode} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} style={field} /></div>
}

export default function IntakePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [form, setForm] = useState<IntakeView | null>(null)
  const [answers, setAnswers] = useState<IntakeAnswers | null>(null)
  const [lang, setLang] = useState<'fr' | 'en'>('fr')
  const [gone, setGone] = useState('')
  const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [up, setUp] = useState<{ done: number; total: number } | null>(null)
  const [photoError, setPhotoError] = useState('')
  const dirty = useRef(false)
  const T = STR[lang]
  const inLang = (m: string) => (lang === 'fr' ? errorFr(m) : m)
  const api = `/api/intake/${token}`

  useEffect(() => {
    fetch(api).then(async (r) => {
      const d = await r.json().catch(() => null)
      if (!r.ok || !d?.ok) { setGone(shownError(d?.error || 'This link is not valid.')); return }
      setForm(d.form); setAnswers(d.form.answers); setLang(d.form.lang === 'en' ? 'en' : 'fr')
    }).catch(() => setGone(shownError('This page could not load. Check your connection and open the link again.')))
  }, [api])

  // Save by itself, a moment after the last change.
  useEffect(() => {
    if (!answers || !dirty.current) return
    setSave('saving')
    const t = setTimeout(async () => {
      try {
        const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers, lang }) })
        const d = await r.json()
        if (!r.ok || !d.ok) throw new Error(d.error)
        dirty.current = false; setSave('saved')
      } catch { setSave('failed') }
    }, 1200)
    return () => clearTimeout(t)
  }, [answers, lang, api])

  const change = (patch: Partial<IntakeAnswers>) => { dirty.current = true; setAnswers((a) => (a ? { ...a, ...patch } : a)) }
  const num = (v: string) => { const d = v.replace(/[^0-9]/g, ''); return d ? Math.min(100_000_000, parseInt(d, 10)) : null }
  const shown = (n: number | null) => (n == null ? '' : new Intl.NumberFormat('fr-FR').format(n))

  const addFiles = async (kind: 'logo' | 'photo', list: FileList | null) => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/')).slice(0, kind === 'logo' ? 1 : 30)
    if (!files.length) return
    setPhotoError(''); setUp({ done: 0, total: files.length })
    let failed = ''
    for (let i = 0; i < files.length; i++) {
      try {
        const body = new FormData()
        body.append('kind', kind); body.append('file', await shrink(files[i]), 'photo.jpg')
        const r = await fetch(`${api}/upload`, { method: 'POST', body })
        const d = await r.json().catch(() => null)
        if (!r.ok || !d?.ok) throw new Error(d?.error ? inLang(d.error) : T.photoFail)
        setForm(d.form)
      } catch (e) { failed = (e as Error).message || T.photoFail }
      setUp({ done: i + 1, total: files.length })
    }
    setUp(null); setPhotoError(failed)
  }
  const removePhoto = async (url: string) => {
    const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ removePhoto: url }) })
    const d = await r.json().catch(() => null)
    if (r.ok && d?.ok) setForm(d.form)
  }
  const submit = async () => {
    if (!answers || sending) return
    setSending(true); setSendError('')
    try {
      const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers, lang, submit: true }) })
      const d = await r.json().catch(() => null)
      if (!r.ok || !d?.ok) throw new Error(d?.error ? inLang(d.error) : T.notSaved)
      dirty.current = false; setForm(d.form); setSave('saved')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) { setSendError((e as Error).message) }
    setSending(false)
  }

  const page: React.CSSProperties = { minHeight: '100vh', background: 'var(--pf-bg)', padding: '20px 16px 48px' }
  if (gone) return (
    <div data-theme="dark" className="pf-ambient" style={{ ...page, display: 'grid', placeItems: 'center' }}>
      <div role="alert" style={{ maxWidth: '26rem', textAlign: 'center' }}>
        <h1 style={{ ...h2, fontSize: '1.375rem' }}>{STR.fr.gone} · {STR.en.gone}</h1>
        <p style={hint}>{gone}</p>
      </div>
    </div>
  )
  if (!form || !answers) return <div data-theme="dark" style={{ ...page, display: 'grid', placeItems: 'center' }}><p style={hint}>{STR.fr.loading}</p></div>

  const offers = answers.offers.length ? answers.offers : [{ name: '', price: null, unit: 'person' as IntakeUnit }]
  const extras = answers.extraGuests
  return (
    <div data-theme="dark" className="pf-ambient" style={page} lang={lang}>
      <main style={{ maxWidth: '38rem', margin: '0 auto' }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '18px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
            <img src="/images/brand/palmera-palm-192.png" alt="" width={26} height={26} />
            <span style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: '14px', letterSpacing: '0.12em' }}>PALMERA</span>
          </span>
          <div role="group" aria-label="Language" style={{ display: 'flex', border: '1px solid var(--pf-border-strong)', borderRadius: '10px', overflow: 'hidden' }}>
            {(['fr', 'en'] as const).map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => { dirty.current = true; setLang(l) }}
                style={{ minWidth: '48px', minHeight: '40px', border: 'none', background: lang === l ? 'var(--pf-gold-soft)' : 'transparent', color: lang === l ? 'var(--pf-gold)' : 'var(--pf-muted)', fontFamily: 'var(--font-sans)', fontSize: '13px', cursor: 'pointer' }}>{l.toUpperCase()}</button>
            ))}
          </div>
        </header>

        <h1 style={{ fontFamily: 'var(--font-display)', color: 'var(--pf-head)', fontSize: 'clamp(1.5rem, 6vw, 2rem)', fontWeight: 600, margin: '0 0 8px' }}>{T.hello}{form.company ? `, ${form.company}` : ''}</h1>
        <p style={{ ...hint, fontSize: '15px' }}>{T.intro}</p>

        {form.status === 'submitted' && (
          <div role="status" className="pf-glass pf-glass-gold" style={{ ...section }}>
            <h2 style={h2}>✓ {T.sentTitle}</h2>
            <p style={{ ...hint, margin: 0 }}>{T.sentBody}</p>
          </div>
        )}

        <section className="pf-glass" style={section}>
          <h2 style={h2}>{T.s1}</h2><p style={hint}>{T.s1h}</p>
          <Text label={T.s1} type="tel" inputMode="tel" value={answers.whatsapp} placeholder={T.s1ph} onChange={(v) => change({ whatsapp: v })} />
        </section>

        <section className="pf-glass" style={section}>
          <h2 style={h2}>{T.s2}</h2><p style={hint}>{T.s2h}</p>
          {offers.map((o, i) => {
            const set = (patch: Partial<typeof o>) => change({ offers: offers.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
            return (
              <div key={i} style={{ padding: '12px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none', display: 'grid', gap: '10px' }}>
                <Text label={`${T.name} ${offers.length > 1 ? i + 1 : ''}`} value={o.name} placeholder={T.namePh} onChange={(v) => set({ name: v })} />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))', gap: '10px' }}>
                  {o.unit !== 'request' && <Text label={T.price} inputMode="numeric" value={shown(o.price)} placeholder="0" onChange={(v) => set({ price: num(v) })} />}
                  <div>
                    <label htmlFor={`unit-${i}`} style={label}>{T.unit}</label>
                    <select id={`unit-${i}`} value={o.unit} onChange={(e) => set({ unit: e.target.value as IntakeUnit, ...(e.target.value === 'request' ? { price: null } : {}) })} style={field}>
                      {UNITS.map((u) => <option key={u} value={u}>{T.units[u]}</option>)}
                    </select>
                  </div>
                </div>
                {offers.length > 1 && <div><button type="button" onClick={() => change({ offers: offers.filter((_, j) => j !== i) })} style={quiet}>{T.remove}</button></div>}
              </div>
            )
          })}
          <button type="button" onClick={() => change({ offers: [...offers, { name: '', price: null, unit: 'person' }] })} style={{ ...ghost, marginTop: '6px' }}>{T.addOffer}</button>
        </section>

        <section className="pf-glass" style={section}>
          <h2 style={h2}>{T.s3}</h2><p style={hint}>{T.s3h}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))', gap: '10px', marginBottom: '16px' }}>
            <Text label={T.checkIn} type="time" value={answers.checkIn ?? ''} onChange={(v) => change({ checkIn: v || null })} />
            <Text label={T.checkOut} type="time" value={answers.checkOut ?? ''} onChange={(v) => change({ checkOut: v || null })} />
          </div>
          <p style={{ ...label, fontSize: '13px', color: 'var(--pf-text)' }}>{T.extra}</p>
          {extras.map((g, i) => {
            const set = (patch: Partial<typeof g>) => change({ extraGuests: extras.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
            return (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))', gap: '10px', padding: '10px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
                <Text label={T.who} value={g.who} placeholder={T.whoPh} onChange={(v) => set({ who: v })} />
                <Text label={T.price} inputMode="numeric" value={shown(g.price)} placeholder="0" onChange={(v) => set({ price: num(v) })} />
                <div><button type="button" onClick={() => change({ extraGuests: extras.filter((_, j) => j !== i) })} style={quiet}>{T.remove}</button></div>
              </div>
            )
          })}
          <button type="button" onClick={() => change({ extraGuests: [...extras, { who: '', price: null }] })} style={ghost}>{T.addExtra}</button>
        </section>

        <section className="pf-glass" style={section}>
          <h2 style={h2}>{T.s4}</h2><p style={hint}>{T.s4h}</p>
          <div role="radiogroup" aria-label={T.s4} style={{ display: 'grid', gap: '4px', marginBottom: '14px' }}>
            {TIERS.map((t) => (
              <label key={t} style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '44px', fontFamily: 'var(--font-sans)', fontSize: '15px', color: 'var(--pf-text)', cursor: 'pointer' }}>
                <input type="radio" name="tier" checked={answers.cancellation === t} onChange={() => change({ cancellation: t })} style={{ width: '18px', height: '18px', accentColor: 'var(--pf-gold)' }} />
                {T.tiers[t]}
              </label>
            ))}
          </div>
          <Text label={T.note} value={answers.cancellationNote} placeholder={T.notePh} onChange={(v) => change({ cancellationNote: v })} />
        </section>

        <section className="pf-glass" style={section}>
          <h2 style={h2}>{T.s5}</h2><p style={hint}>{T.s5h}</p>
          <p style={{ ...label, fontSize: '13px', color: 'var(--pf-text)' }}>{T.logo}</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '18px' }}>
            {form.files.logo && <img src={form.files.logo} alt={T.logo} style={{ width: '64px', height: '64px', objectFit: 'contain', borderRadius: '10px', border: '1px solid var(--pf-border)', background: '#fff' }} />}
            <label style={{ ...ghost, display: 'inline-flex', alignItems: 'center' }}>
              {form.files.logo ? T.changeLogo : T.addLogo}
              <input type="file" accept="image/*" onChange={(e) => { addFiles('logo', e.target.files); e.target.value = '' }} style={{ position: 'absolute', width: '1px', height: '1px', opacity: 0 }} />
            </label>
          </div>
          <p style={{ ...label, fontSize: '13px', color: 'var(--pf-text)' }}>{T.photos}{form.files.photos.length ? ` · ${form.files.photos.length}` : ''}</p>
          {form.files.photos.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(5.5rem, 1fr))', gap: '8px', marginBottom: '12px' }}>
              {form.files.photos.map((u, i) => (
                <div key={u} style={{ position: 'relative', aspectRatio: '1', borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--pf-border)' }}>
                  <img src={u} alt={`${T.photos} ${i + 1}`} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  <button type="button" aria-label={`${T.remove} ${T.photos} ${i + 1}`} onClick={() => removePhoto(u)}
                    style={{ position: 'absolute', top: '4px', right: '4px', width: '32px', height: '32px', borderRadius: '50%', border: 'none', background: 'rgba(10,14,24,0.78)', color: '#fff', fontSize: '16px', cursor: 'pointer' }}>×</button>
                </div>
              ))}
            </div>
          )}
          <label style={{ ...ghost, display: 'inline-flex', alignItems: 'center', opacity: up ? 0.6 : 1 }}>
            {up ? `${T.sending} ${Math.min(up.done + 1, up.total)} ${T.of} ${up.total}…` : T.addPhotos}
            <input type="file" accept="image/*" multiple disabled={!!up} onChange={(e) => { addFiles('photo', e.target.files); e.target.value = '' }} style={{ position: 'absolute', width: '1px', height: '1px', opacity: 0 }} />
          </label>
          {photoError && <p role="alert" style={{ ...hint, color: 'var(--pf-alert)', margin: '10px 0 0' }}>{photoError}</p>}
        </section>

        <section className="pf-glass" style={section}>
          <h2 style={h2}>{T.s6}</h2>
          <label htmlFor="notes" style={{ ...label, position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{T.s6}</label>
          <textarea id="notes" rows={4} value={answers.notes} placeholder={T.s6ph} onChange={(e) => change({ notes: e.target.value })} style={{ ...field, resize: 'vertical', lineHeight: 1.5 }} />
        </section>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', marginTop: '18px' }}>
          <button type="button" onClick={submit} disabled={sending || !!up}
            style={{ minHeight: '48px', padding: '12px 26px', borderRadius: '12px', border: 'none', background: 'var(--pf-gold-deep)', color: '#f4ecdb', fontFamily: 'var(--font-sans)', fontSize: '15px', letterSpacing: '0.03em', cursor: 'pointer', opacity: sending || up ? 0.6 : 1 }}>
            {sending ? T.sendingForm : T.send}
          </button>
          <span role="status" style={{ fontFamily: 'var(--font-sans)', fontSize: '13px', color: save === 'failed' ? 'var(--pf-alert)' : 'var(--pf-muted)' }}>
            {save === 'saving' ? T.saving : save === 'saved' ? `✓ ${T.saved}` : save === 'failed' ? T.notSaved : ''}
          </span>
        </div>
        {sendError && <p role="alert" style={{ ...hint, color: 'var(--pf-alert)', marginTop: '10px' }}>{sendError}</p>}
      </main>
    </div>
  )
}
