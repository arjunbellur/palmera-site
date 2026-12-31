'use client'
// Partner: codes the business gives out. Sent back while Palmera keeps them closed.
import { useRouter } from 'next/navigation'
import { usePartner } from '../PartnerContext'
import { ScreenHeader } from '@/components/partner/ui'
import CodesPanel from '@/components/partner/CodesPanel'

export default function PartnerCodes() {
  const { company, locale } = usePartner()
  const router = useRouter()
  return (
    <div className="pf-in">
      <ScreenHeader title={locale === 'fr' ? 'Codes promo' : 'Codes'} />
      {company?.id && <CodesPanel key={company.id} companyId={company.id} locale={locale} onClosed={() => router.replace('/partner/push')} />}
    </div>
  )
}
