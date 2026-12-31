'use client'
// The one checkout for the web: a business's bill and an event (Jordan,
// Dec 21 #65, Dec 23 #87). Four fields and one button; the card is entered
// on Stripe's own page.
import { useEffect, useState } from 'react'
import { cheapestPick, usdMinor, type PayMethod, type WebGroup } from '@/lib/web-pay'
import { fcfa } from './money'
import TablePlan from './TablePlan'

const NAVY = '#14244C', NUIT = '#0A1328', CREAM = '#F5E8D2', SAND = '#DACAB3'
const T = {
  fr: { first: 'Prénom', last: 'Nom', phone: 'Téléphone', email: 'E-mail', pay: 'Payer', wait: 'Ouverture…', news: 'Recevoir les offres de Palmera par e-mail', card: 'Carte', by: 'Payer avec', wave: 'Wave', orange: 'Orange Money', next: 'Vous validez le paiement sur la page suivante.', usd: (v: string) => `Débité en dollars : ${v} $`, share: (b: string) => `Vos coordonnées sont transmises à ${b} pour cette réservation.`, total: 'Total', sold: 'Épuisé', age: (n: number) => `Tout le monde a au moins ${n} ans`, less: 'Moins', more: 'Plus', net: 'Pas de connexion. Réessayez.' },
  en: { first: 'First name', last: 'Last name', phone: 'Phone', email: 'Email', pay: 'Pay', wait: 'Opening…', news: 'Email me offers from Palmera', card: 'Card', by: 'Pay with', wave: 'Wave', orange: 'Orange Money', next: 'You approve the payment on the next page.', usd: (v: string) => `Charged in dollars: $${v}`, share: (b: string) => `Your details are shared with ${b} for this booking.`, total: 'Total', sold: 'Sold out', age: (n: number) => `Everyone is ${n} or older`, less: 'Less', more: 'More', net: 'No connection. Try again.' },
}
const text: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '1rem', lineHeight: 1.45 }
const field: React.CSSProperties = { ...text, width: '100%', boxSizing: 'border-box', background: '#fff', color: NUIT, border: `1px solid ${SAND}`, borderRadius: '0.625rem', padding: '0.8125rem 0.875rem' }

function Checkout({ locale, total, business, mobile, request, ready = true }: { locale: 'fr' | 'en'; total: number; business: string; mobile: boolean; request: Record<string, unknown>; ready?: boolean }) {
  const s = T[locale]
  const [b, setB] = useState({ firstName: '', lastName: '', phone: '', email: '' })
  const [newsOk, setNewsOk] = useState(false)
  const [method, setMethod] = useState<PayMethod>('card')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Coming back from the payment page with the back button.
  useEffect(() => { const f = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false) }; window.addEventListener('pageshow', f); return () => window.removeEventListener('pageshow', f) }, [])
  const input = (k: keyof typeof b, label: string, more: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label style={{ ...text, fontSize: '0.875rem', display: 'grid', gap: '0.3125rem' }}>{label}<input required style={field} value={b[k]} onChange={(e) => setB({ ...b, [k]: e.target.value })} {...more} /></label>
  )
  const pay = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const r = await fetch('/api/pay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...request, buyer: { ...b, newsOk }, method, lang: locale }) })
      const d = await r.json().catch(() => null) as { ok?: boolean; url?: string; error?: string } | null
      if (!d?.ok || !d.url) throw new Error(d?.error || s.net)
      window.location.href = d.url
    } catch (err) { setError(err instanceof TypeError ? s.net : (err as Error).message); setBusy(false) }
  }
  const off = busy || !ready || total <= 0
  return (
    <form onSubmit={pay} style={{ display: 'grid', gap: '0.875rem' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))', gap: '0.875rem' }}>
        {input('firstName', s.first, { autoComplete: 'given-name' })}{input('lastName', s.last, { autoComplete: 'family-name' })}
      </div>
      {input('phone', s.phone, { type: 'tel', autoComplete: 'tel', placeholder: '+221 77 000 00 00' })}
      {input('email', s.email, { type: 'email', autoComplete: 'email' })}
      <label style={{ ...text, fontSize: '0.9375rem', display: 'flex', gap: '0.625rem', alignItems: 'center' }}><input type="checkbox" checked={newsOk} onChange={(e) => setNewsOk(e.target.checked)} style={{ width: '1.25rem', height: '1.25rem', flexShrink: 0, accentColor: NAVY }} />{s.news}</label>
      {mobile && <fieldset style={{ border: 'none', padding: 0, margin: 0, minWidth: 0 }}>
        <legend style={{ ...text, fontSize: '0.875rem', padding: '0 0 0.3125rem' }}>{s.by}</legend>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          {(['card', 'wave', 'orange'] as const).map((m) => (
            <label key={m} style={{ ...text, flex: '1 1 auto', whiteSpace: 'nowrap', display: 'flex', gap: '0.5rem', alignItems: 'center', padding: '0.75rem 0.875rem', borderRadius: '0.625rem', background: '#fff', color: NUIT, border: `1px solid ${method === m ? NAVY : SAND}`, boxShadow: method === m ? `inset 0 0 0 1px ${NAVY}` : 'none', cursor: 'pointer' }}>
              <input type="radio" name="method" checked={method === m} onChange={() => { setMethod(m); setError('') }} style={{ width: '1.125rem', height: '1.125rem', accentColor: NAVY, margin: 0 }} />{s[m]}
            </label>
          ))}
        </div>
      </fieldset>}
      {error && <p role="alert" style={{ ...text, color: '#A3211B', margin: 0 }}>{error}</p>}
      <button type="submit" disabled={off} style={{ ...text, fontWeight: 600, fontSize: '1.0625rem', background: NAVY, color: CREAM, border: 'none', borderRadius: '0.625rem', padding: '1rem', cursor: 'pointer', opacity: off ? 0.55 : 1 }}>{busy ? s.wait : `${s.pay} ${total > 0 ? fcfa(total) : ''}`}</button>
      <p style={{ ...text, fontSize: '0.8125rem', color: '#4A4A48', margin: 0 }}>{method !== 'card' ? `${s.next} ` : total > 0 ? `${s.usd((usdMinor(total) / 100).toFixed(2))}. ` : ''}{s.share(business)}</p>
    </form>
  )
}
export const BillCheckout = ({ token, total, business, mobile, locale }: { token: string; total: number; business: string; mobile: boolean; locale: 'fr' | 'en' }) => <Checkout mobile={mobile} locale={locale} total={total} business={business} request={{ token }} />

export function EventCheckout({ experienceId, business, groups, base, perPerson, minAge, terms, plan, mobile, locale }: { mobile: boolean; /** The table plan, if the event has one. */ plan?: string; experienceId: string; business: string; groups: WebGroup[]; base: number; perPerson: boolean; minAge: number | null; terms: string; locale: 'fr' | 'en' }) {
  const s = T[locale]
  const [q, setQ] = useState<Record<string, number>>(() => cheapestPick(groups, base))
  const [age, setAge] = useState(false)
  const inGroup = (g: WebGroup, from = q) => g.options.reduce((n, o) => n + (from[o.id] || 0), 0)
  const any = groups.some((g) => inGroup(g) > 0)
  // A base charged once, with one required choice: that choice shows its full price.
  const lead = groups.find((g) => g.required && g.single), add = perPerson ? 0 : base
  const total = any ? add + groups.reduce((t, g) => t + g.options.reduce((x, o) => x + o.price * (q[o.id] || 0), 0), 0) : 0
  const ready = any && groups.every((g) => !g.required || inGroup(g) > 0) && (!minAge || age)
  const step = (g: WebGroup, id: string, by: number, max: number) => setQ((c) => {
    if (by > 0 && !g.single && inGroup(g, c) >= g.max) return c
    const n = Math.max(0, Math.min(max, (c[id] || 0) + by)), next = { ...c }
    if (g.single) for (const o of g.options) delete next[o.id]
    if (n) next[id] = n; else delete next[id]
    return next
  })
  const btn: React.CSSProperties = { width: '2.75rem', height: '2.75rem', borderRadius: '50%', border: `1px solid ${NAVY}`, background: 'transparent', color: NAVY, fontSize: '1.25rem', lineHeight: 1, cursor: 'pointer', padding: 0 }
  return (
    <div style={{ background: CREAM, color: NUIT, borderRadius: '1rem', padding: 'clamp(1.125rem, 4vw, 1.75rem)', display: 'grid', gap: '1.5rem' }}>
      {plan && <TablePlan url={plan} locale={locale} />}
      {groups.map((g) => (
        <fieldset key={g.id} style={{ border: 'none', padding: 0, margin: 0, minWidth: 0 }}>
          <legend style={{ fontFamily: 'var(--font-serif)', fontSize: '1.25rem', padding: '0 0 0.5rem' }}>{g.name}</legend>
          {g.options.map((o) => (
            <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem 0', borderTop: `1px solid ${SAND}`, opacity: o.soldOut ? 0.5 : 1 }}>
              <span style={{ ...text, flex: 1, minWidth: 0 }}>{o.name}{o.color && <span aria-hidden style={{ display: 'inline-block', width: '0.75rem', height: '0.75rem', borderRadius: '0.1875rem', background: o.color, marginLeft: '0.5rem' }} />}<span style={{ display: 'block', fontSize: '0.9375rem', fontVariantNumeric: 'tabular-nums' }}>{o.soldOut ? s.sold : fcfa(o.price + (g === lead ? add : 0))}</span></span>
              {!o.soldOut && (g.single
                ? <input type="radio" name={g.id} aria-label={o.name} checked={!!q[o.id]} onChange={() => step(g, o.id, 1, 1)} style={{ width: '1.5rem', height: '1.5rem', accentColor: NAVY }} />
                : <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <button type="button" aria-label={`${s.less}: ${o.name}`} style={{ ...btn, opacity: q[o.id] ? 1 : 0.35 }} disabled={!q[o.id]} onClick={() => step(g, o.id, -1, o.max)}>−</button>
                    <span aria-live="polite" style={{ ...text, minWidth: '1.25rem', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{q[o.id] || 0}</span>
                    <button type="button" aria-label={`${s.more}: ${o.name}`} style={{ ...btn, opacity: (q[o.id] || 0) >= o.max ? 0.35 : 1 }} disabled={(q[o.id] || 0) >= o.max} onClick={() => step(g, o.id, 1, o.max)}>+</button>
                  </span>)}
            </div>
          ))}
        </fieldset>
      ))}
      <div style={{ display: 'grid', gap: '0.875rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: `2px solid ${NAVY}`, paddingTop: '0.875rem' }}><span style={text}>{s.total}</span><strong style={{ ...text, fontSize: '1.375rem', fontVariantNumeric: 'tabular-nums' }}>{fcfa(total)}</strong></div>
        <span style={{ ...text, fontSize: '0.875rem' }}>{terms}</span>
        {minAge && <label style={{ ...text, display: 'flex', gap: '0.625rem', alignItems: 'center' }}><input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} style={{ width: '1.25rem', height: '1.25rem', accentColor: NAVY }} />{s.age(minAge)}</label>}
      </div>
      <Checkout mobile={mobile} locale={locale} total={total} business={business} ready={ready} request={{ experienceId, items: Object.entries(q).map(([optionId, quantity]) => ({ optionId, quantity })), ageConfirmed: age }} />
    </div>
  )
}

/** After paying: waits for Stripe's word, then reloads into the ticket. */
export function WaitForPayment({ id, label }: { id: string; label: string }) {
  useEffect(() => {
    let n = 0
    const t = setInterval(async () => {
      if (++n > 100) return clearInterval(t)
      const r = await fetch(`/api/pay?payment=${id}`, { cache: 'no-store' }).then((x) => x.json()).catch(() => null) as { status?: string } | null
      if (r?.status && r.status !== 'open') window.location.reload()
    }, 3000)
    return () => clearInterval(t)
  }, [id])
  return <p role="status" style={{ ...text, margin: 0 }}>{label}</p>
}
