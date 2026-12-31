'use client'
// Partner: the business's own client list, and inviting people on it.
import { usePartner } from '../PartnerContext'
import { ScreenHeader } from '@/components/partner/ui'
import ClientsPanel from '@/components/partner/ClientsPanel'

export default function PartnerClients() {
  const { company, locale } = usePartner()
  return (
    <div className="pf-in">
      <ScreenHeader title={locale === 'fr' ? 'Mes clients' : 'My clients'} />
      {company?.id && <ClientsPanel key={company.id} companyId={company.id} locale={locale} />}
    </div>
  )
}
