'use client'
// A business's own guest photos, to reuse on its listings.
import { usePartner } from '../../PartnerContext'
import { t } from '../../i18n'
import { ScreenHeader } from '@/components/partner/ui'
import GuestPhotos from '@/components/partner/GuestPhotos'

export default function PartnerGuestPhotos() {
  const { company, locale } = usePartner()
  return (
    <div className="pf-in">
      <ScreenHeader title={t(locale, 'guest_photos')} />
      {company?.id && <GuestPhotos key={company.id} companyId={company.id} lang={locale} />}
    </div>
  )
}
