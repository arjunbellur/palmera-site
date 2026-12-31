'use client'
// The partner's amendments, above the agreement they change. Nothing to show,
// nothing on the page.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { t } from '@/app/partner/i18n'
import { Chip, GhostButton, PrimaryButton, SectionTitle, SettingRow, card } from './ui'
import { loadAmendments } from '@/lib/use-amendments'
import { formatAgreementDate } from '@/lib/partner-agreement'
import type { Amendment } from '@/lib/amendment-shape'

export default function AmendmentList({ locale, base = '/partner/agreement/amendment' }: { locale: 'fr' | 'en'; base?: string }) {
  const router = useRouter()
  const L = (k: string) => t(locale, k)
  const [list, setList] = useState<Amendment[]>([])
  const [failed, setFailed] = useState(false)
  const load = () => loadAmendments().then((l) => { setList(l); setFailed(false) }).catch(() => setFailed(true))
  useEffect(() => { void load() }, [])
  if (!failed && !list.length) return null
  return (
    <div className="no-print" style={{ marginBottom: '22px' }}>
      <SectionTitle>{L('am_title')}</SectionTitle>
      <div style={{ ...card, paddingTop: '6px', paddingBottom: '6px' }}>
        {failed && <SettingRow first label={L('ag_load_error')} control={<GhostButton onClick={load}>{L('ag_retry')}</GhostButton>} />}
        {list.map((a, i) => {
          const open = () => router.push(`${base}/${encodeURIComponent(a.id)}`)
          return (
            <SettingRow key={a.id} first={i === 0} label={`${a.number}. ${a.title[locale]}`}
              value={a.countersign ? `${L('am_done')} · ${formatAgreementDate(a.countersign.executedAt, locale)}` : a.signature ? `${L('am_signed')} · ${formatAgreementDate(a.signature.signedAt, locale)}` : undefined}
              control={a.status === 'sent'
                ? <span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}><Chip tone="gold">{L('am_wait')}</Chip><PrimaryButton onClick={open}>{L('am_sign')}</PrimaryButton></span>
                : <GhostButton onClick={open}>{L('am_open')}</GhostButton>} />
          )
        })}
      </div>
    </div>
  )
}
