'use client'
// One amendment: read it, sign it as the agreement was signed, print it. Used
// by the partner dashboard and, before a first listing is live, by onboarding.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { t } from '@/app/partner/i18n'
import { amendmentContent, amendmentSignatures, type Amendment } from '@/lib/amendment-shape'
import { loadAmendments, signAmendmentAs } from '@/lib/use-amendments'
import { formatAgreementDate } from '@/lib/partner-agreement'
import { Chip, EmptyState, GhostButton, PrimaryButton, ScreenHeader, Skeleton, card, fieldLabel, fieldStyle } from './ui'
import { FileSignature } from 'lucide-react'
const AgreementDocument = dynamic(() => import('@/components/dashboard/AgreementDocument'), { ssr: false })

export default function AmendmentView({ id, locale, backTo }: { id: string; locale: 'fr' | 'en'; backTo: string }) {
  const router = useRouter()
  const L = (k: string) => t(locale, k)
  const [a, setA] = useState<Amendment | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setFailed(false)
    loadAmendments().then((l) => { if (live) setA(l.find((x) => x.id === id) ?? null) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [id, attempt])

  const back = <GhostButton onClick={() => router.push(backTo)}>{L('am_back')}</GhostButton>
  if (failed || a === null) {
    return (
      <>
        <ScreenHeader label={L('ag_label')} title={L('am_label')} />
        <EmptyState icon={<FileSignature size={22} strokeWidth={1.75} />} title={failed ? L('ag_load_error') : L('am_none')} body=""
          action={failed ? <GhostButton onClick={() => setAttempt((n) => n + 1)}>{L('ag_retry')}</GhostButton> : back} />
      </>
    )
  }
  if (!a) return <Skeleton height="24rem" />

  const sign = async () => {
    setBusy(true); setError('')
    try { setA(await signAmendmentAs({ id: a.id, versionId: a.versionId, typedSignature: name, signatoryRole: role, accepted, locale })) }
    catch { setError(L('am_fail')) }
    setBusy(false)
  }
  return (
    <div id="agreement-print">
      <style>{`@media print {
        body * { visibility: hidden !important; }
        #agreement-print, #agreement-print * { visibility: visible !important; }
        #agreement-print { position: absolute; inset: 0; padding: 1.5rem; background: #fff; }
        .no-print, .no-print * { display: none !important; }
        .agreement-doc-scroll { max-height: none !important; overflow: visible !important; }
      }`}</style>
      <div className="no-print" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap' }}>
        <ScreenHeader label={`${L('am_label')} ${a.number}`} title={a.title[locale]} intro={a.reason[locale]} />
        <div style={{ paddingTop: '4px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {back}
          <GhostButton onClick={() => window.print()}>{L('ag_print')}</GhostButton>
        </div>
      </div>
      {a.signature && (
        <div className="no-print" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <Chip tone="green">{L('am_signed')} {formatAgreementDate(a.signature.signedAt, locale)} · {a.signature.typedSignature}</Chip>
          {a.countersign ? <Chip tone="gold">{L('ag_countersigned')} {formatAgreementDate(a.countersign.executedAt, locale)} · {a.countersign.signatoryName}</Chip> : <Chip tone="neutral">{L('ag_pending')}</Chip>}
        </div>
      )}
      <AgreementDocument content={amendmentContent(a, locale)} locale={locale} signatures={amendmentSignatures(a, locale)} />
      {a.status === 'sent' && (
        <div className="no-print" style={{ ...card, marginTop: '16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))', gap: '0 14px' }}>
            <div><label htmlFor="am-name" style={fieldLabel}>{L('am_name')}</label><input id="am-name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} style={fieldStyle} /></div>
            <div><label htmlFor="am-role" style={fieldLabel}>{L('am_role')}</label><input id="am-role" autoComplete="organization-title" maxLength={120} value={role} onChange={(e) => setRole(e.target.value)} style={fieldStyle} /></div>
          </div>
          <label style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '16px 0', fontFamily: 'var(--font-sans)', fontSize: '13.5px', color: 'var(--pf-text)', cursor: 'pointer' }}>
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} style={{ width: '20px', height: '20px', flexShrink: 0 }} />{L('am_ack')}
          </label>
          <PrimaryButton disabled={busy || !accepted || !name.trim() || !role.trim()} onClick={sign}>{busy ? L('am_busy') : L('am_go')}</PrimaryButton>
          {error && <p role="alert" style={{ fontFamily: 'var(--font-sans)', fontSize: '12.5px', color: 'var(--pf-alert)', margin: '12px 0 0' }}>{error}</p>}
        </div>
      )}
    </div>
  )
}
