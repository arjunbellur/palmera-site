'use client'
// Partner: write to the members who booked with the business, or follow it.
import { usePartner } from '../PartnerContext'
import { ScreenHeader } from '@/components/partner/ui'
import PushPanel from '@/components/admin/PushPanel'

export default function PartnerPush() {
  const { company, locale } = usePartner()
  return (
    <div className="pf-in">
      <ScreenHeader title={locale === 'fr' ? 'Messages à vos clients' : 'Message your guests'} />
      {company?.id && <PushPanel key={company.id} api="/api/partner/push" companyId={company.id} locale={locale} />}
    </div>
  )
}
