'use client'
// Bills: the business bills a group for a stay or an event; the group pays
// it between them in the app. (Panel shared with admin.)
import { usePartner } from '../PartnerContext'
import { ScreenHeader } from '@/components/partner/ui'
import BillsPanel from '@/components/admin/BillsPanel'

export default function BillsPage() {
  const { company, locale } = usePartner()
  return (
    <div className="pf-in">
      <ScreenHeader title={locale === 'fr' ? 'Factures' : 'Bills'} />
      {company?.id && <BillsPanel key={company.id} companyId={company.id} api="/api/partner/bills" locale={locale} />}
    </div>
  )
}
