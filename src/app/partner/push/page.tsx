'use client'
// Partner: write to the members who booked with the business, or follow it.
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-client'
import { usePartner } from '../PartnerContext'
import { ScreenHeader } from '@/components/partner/ui'
import PushPanel from '@/components/admin/PushPanel'
import VipPanel from '@/components/partner/VipPanel'
import NewCustomers from '@/components/partner/NewCustomers'

export default function PartnerPush() {
  const { company, locale } = usePartner()
  // Codes stay out of sight until Palmera opens them.
  const [codes, setCodes] = useState(false)
  const id = company?.id
  useEffect(() => {
    let on = true
    setCodes(false)
    if (id) adminApi<{ live: boolean }>('GET', `/api/partner/codes?companyId=${encodeURIComponent(id)}`).then((r) => { if (on) setCodes(r.live) }).catch(() => {})
    return () => { on = false }
  }, [id])
  const link: React.CSSProperties = { fontFamily: 'var(--font-sans)', fontSize: '13px', color: 'var(--pf-gold)', textDecoration: 'none' }
  return (
    <div className="pf-in">
      <ScreenHeader title={locale === 'fr' ? 'Abonnés et messages' : 'Followers and messages'} aside={
        <span style={{ display: 'flex', gap: '18px' }}>
          <Link href="/partner/clients" style={link}>{locale === 'fr' ? 'Mes clients' : 'My clients'}</Link>
          {codes && <Link href="/partner/codes" style={link}>{locale === 'fr' ? 'Codes promo' : 'Codes'}</Link>}
        </span>} />
      {company?.id && <PushPanel key={company.id} api="/api/partner/push" companyId={company.id} locale={locale} />}
      {company?.id && <NewCustomers key={`new-${company.id}`} companyId={company.id} locale={locale} />}
      {company?.id && <VipPanel key={`vip-${company.id}`} companyId={company.id} locale={locale} />}
    </div>
  )
}
