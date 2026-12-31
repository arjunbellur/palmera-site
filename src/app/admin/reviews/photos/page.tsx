'use client'
// Admin: photos and videos guests added to their reviews, every business.
import { ScreenHeader } from '@/components/partner/ui'
import GuestPhotos from '@/components/partner/GuestPhotos'

export default function AdminGuestPhotos() {
  return (
    <div className="pf-in">
      <ScreenHeader title="Guest photos" />
      <GuestPhotos companyId={null} lang="en" />
    </div>
  )
}
