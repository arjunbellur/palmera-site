'use client'
// AI access for one business: Owner and team Admin (Jordan, Dec 21 #56).
import { usePartner } from '../PartnerContext'
import { ScreenHeader } from '@/components/partner/ui'
import BusinessAi from '@/components/partner/BusinessAi'

export default function PartnerAi() {
  const { company, locale } = usePartner()
  return (
    <div className="pf-in">
      <ScreenHeader title={locale === 'fr' ? 'Accès IA' : 'AI access'} />
      {company?.id && <BusinessAi key={company.id} companyId={company.id} locale={locale} />}
    </div>
  )
}
