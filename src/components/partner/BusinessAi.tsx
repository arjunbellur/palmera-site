'use client'
// A business connects its own Claude (Jordan, Dec 21 #56). The link is shown
// once; it reaches this business only (src/lib/ai/business.ts). In the
// partner dashboard, and on the admin business page with Palmera's off switch.
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { PrimaryButton, GhostButton, Chip, Switch } from '@/components/partner/ui'

interface KeyRow { id: string; name: string; live: boolean; createdAt: string | null; lastUsedAt: string | null }
interface AuditRow { id: string; by: string; ok: boolean; summary: string; at: string | null }
const API = '/api/partner/ai-keys'
const T = {
  fr: { connect: 'Connecter Claude', live: 'Autoriser les modifications en ligne', copy: 'Copier le lien', copied: 'Copié', open: 'Ouvrir Claude', s1: 'Copiez votre lien. Il ne s’affiche qu’une fois.', s2: 'Dans Claude : Connecteurs, Ajouter, Connecteur personnalisé. Collez le lien.', s3: 'Demandez : « Où en est mon établissement ? »', secret: 'Privé, comme un mot de passe.', done: 'Terminé', off: 'Désactivé par Palmera', disconnect: 'Déconnecter', sure: 'Déconnecter maintenant', never: 'jamais utilisé', used: 'utilisé le', activity: 'Modifications', none: 'Aucune modification', allow: 'Accès IA pour cet établissement' },
  en: { connect: 'Connect Claude', live: 'Allow live changes', copy: 'Copy link', copied: 'Copied', open: 'Open Claude', s1: 'Copy your link. It is shown only once.', s2: 'In Claude: Connectors, Add, Custom connector. Paste the link.', s3: 'Ask: “How is my business doing?”', secret: 'Private, like a password.', done: 'Done', off: 'Switched off by Palmera', disconnect: 'Disconnect', sure: 'Disconnect now', never: 'never used', used: 'used', activity: 'Changes', none: 'No changes yet', allow: 'AI access for this business' },
}
const small: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '12px', color: 'var(--pf-faint)' }
const line: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13.5px', color: 'var(--pf-text)', lineHeight: 1.5 }

export default function BusinessAi({ companyId, locale, admin = false }: { companyId: string; locale: 'fr' | 'en'; admin?: boolean }) {
  const s = T[locale]
  const [data, setData] = useState<{ keys: KeyRow[]; audit: AuditRow[]; off: boolean } | null>(null)
  const [live, setLive] = useState(false)
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [ask, setAsk] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = () => adminApi<{ keys: KeyRow[]; audit: AuditRow[]; off: boolean }>('GET', `${API}?companyId=${encodeURIComponent(companyId)}`).then(setData).catch((e) => setError((e as Error).message))
  useEffect(() => { load() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [companyId])
  const act = async (run: () => Promise<unknown>) => { setBusy(true); setError(''); try { await run(); await load() } catch (e) { setError((e as Error).message) } setBusy(false) }
  const day = (v: string | null) => (v ? new Date(v).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
  if (!data) return error ? <p role="alert" style={{ ...small, color: 'var(--pf-alert)' }}>{error}</p> : null
  const card: React.CSSProperties = { borderRadius: '16px', padding: '18px 20px', marginBottom: '14px', maxWidth: '46rem' }
  return (
    <div>
      {admin && (
        <label style={{ ...line, display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 14px' }}>
          <Switch label={s.allow} on={!data.off} onChange={(on) => act(() => adminApi('PATCH', API, { companyId, off: !on }))} />{s.allow}
        </label>
      )}
      {!admin && (
        <div className="pf-glass" style={card}>
          {data.off ? <Chip tone="neutral">{s.off}</Chip> : url ? (
            <>
              <ol style={{ ...line, margin: 0, paddingLeft: '1.2rem', display: 'grid', gap: '12px' }}>
                <li>{s.s1}<div style={{ marginTop: '8px' }}><PrimaryButton onClick={() => { void navigator.clipboard?.writeText(url); setCopied(true) }}>{copied ? s.copied : s.copy}</PrimaryButton></div></li>
                <li>{s.s2} <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--pf-gold)' }}>{s.open}</a></li>
                <li>{s.s3}</li>
              </ol>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '14px' }}><GhostButton onClick={() => { setUrl(''); setCopied(false) }}>{s.done}</GhostButton><span style={small}>{s.secret}</span></div>
            </>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 20px' }}>
              <PrimaryButton disabled={busy} onClick={() => act(async () => { setUrl((await adminApi<{ url: string }>('POST', API, { companyId, live })).url) })}>{busy ? '…' : s.connect}</PrimaryButton>
              <label style={{ ...line, display: 'flex', alignItems: 'center', gap: '10px' }}><Switch label={s.live} on={live} onChange={setLive} />{s.live}</label>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" style={{ ...small, color: 'var(--pf-alert)', margin: '0 0 12px' }}>{error}</p>}
      {data.keys.length > 0 && (
        <div className="pf-glass" style={{ ...card, paddingTop: '6px', paddingBottom: '6px' }}>
          {data.keys.map((k, i) => (
            <div key={k.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 16px', padding: '12px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
              <div style={{ flex: '1 1 12rem', minWidth: 0 }}><div style={line}>{k.name}</div><div style={small}>{k.lastUsedAt ? `${s.used} ${day(k.lastUsedAt)}` : s.never}</div></div>
              <label style={{ ...small, display: 'flex', alignItems: 'center', gap: '8px' }}><Switch label={s.live} on={k.live} onChange={(on) => act(() => adminApi('PATCH', API, { companyId, id: k.id, live: on }))} />{s.live}</label>
              <GhostButton disabled={busy} onClick={() => ask === k.id ? act(() => adminApi('DELETE', `${API}?companyId=${encodeURIComponent(companyId)}&id=${k.id}`)) : setAsk(k.id)}>{ask === k.id ? s.sure : s.disconnect}</GhostButton>
            </div>
          ))}
        </div>
      )}
      {(data.keys.length > 0 || data.audit.length > 0) && (
        <div className="pf-glass" style={card}>
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '15px', fontWeight: 600, color: 'var(--pf-text)', margin: '0 0 6px' }}>{s.activity}</h2>
          {data.audit.length === 0 ? <p style={{ ...small, margin: 0 }}>{s.none}</p> : data.audit.map((a, i) => (
            <div key={a.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', padding: '9px 0', borderTop: i ? '1px solid var(--pf-border)' : 'none' }}>
              <span style={{ ...line, flex: '1 1 16rem', minWidth: 0, color: a.ok ? 'var(--pf-text)' : 'var(--pf-alert)' }}>{a.summary}</span><span style={small}>{a.by} · {day(a.at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
