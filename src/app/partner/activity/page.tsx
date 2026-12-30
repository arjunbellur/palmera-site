'use client'
import { usePartner } from '../PartnerContext'
import { t } from '../i18n'
import { ScreenHeader } from '@/components/partner/ui'
import ActivityLog from '@/components/partner/ActivityLog'

export default function PartnerActivity() {
  const { company, locale } = usePartner()
  return (
    <div className="pf-in">
      <ScreenHeader title={t(locale, 'nav_activity')} />
      {company?.id && <ActivityLog key={company.id} companyId={company.id} lang={locale} />}
    </div>
  )
}
