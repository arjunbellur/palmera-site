'use client'
// Partner: write to the members who booked with the business, or follow it.
import { usePartner } from '../PartnerContext'
import { ScreenHeader } from '@/components/partner/ui'
import PushPanel from '@/components/admin/PushPanel'
import VipPanel from '@/components/partner/VipPanel'
import NewCustomers from '@/components/partner/NewCustomers'

export default function PartnerPush() {
  const { company, locale } = usePartner()
  return (
    <div className="pf-in">
      <ScreenHeader title={locale === 'fr' ? 'Abonnés et messages' : 'Followers and messages'} />
      {company?.id && <PushPanel key={company.id} api="/api/partner/push" companyId={company.id} locale={locale} />}
      {company?.id && <NewCustomers key={`new-${company.id}`} companyId={company.id} locale={locale} />}
      {company?.id && <VipPanel key={`vip-${company.id}`} companyId={company.id} locale={locale} />}
    </div>
  )
}
